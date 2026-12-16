import { getDatabase } from '@/db/database'
import { getWalletSecretsEncrypted } from '@/db/wallet-persistence'
import { clearArkadeDashboardStore } from '@/lib/arkade/arkade-persistence-store-sync'
import {
  findActiveArkadeAccountSummary,
} from '@/lib/arkade/arkade-accounts'
import {
  ensureSecretsChannel,
} from '@/workers/secrets-channel'
import { ensureArkadeEncryptedSecretsHost } from '@/workers/arkade-persistence-channel'
import { getArkadeWorker, terminateArkadeWorker } from '@/workers/arkade-factory'
import {
  isArkadeDelegatorConfigured,
  isArkadeSupportedNetworkMode,
  type ArkadeSupportedNetworkMode,
} from '@/lib/arkade/arkade-endpoints'
import { isArkadeActiveForNetworkMode } from '@/lib/arkade/arkade-utils'
import { reportUnmatchedPendingPayment } from '@/lib/arkade/unmatched-pending-payment-error'
import {
  hydrateArkadeDashboardAfterSessionOpen,
  openFreshArkadeWorkerSession,
  tryReuseExistingArkadeSession,
  type ArkadeSessionReuseState,
} from '@/lib/wallet/lifecycle/arkade-session-open-helpers'
import { useWalletStore, type NetworkMode } from '@/stores/walletStore'
import {
  configureArkadeSyncForLoadedRail,
  orchestrateArkadePostLoadSync,
} from '@/lib/wallet/lifecycle/arkade-sync-lifecycle-orchestrator'
import { configureUnilateralExitForLoadedWallet } from '@/lib/wallet/lifecycle/unilateral-exit/unilateral-exit-runtime'
import type {
  ArkadeLoadLifecycleSnapshot,
  ArkadeLoadParams,
} from '@/lib/wallet/lifecycle/arkade-load-lifecycle-types'
import type { LockLifecyclePhase } from '@/lib/wallet/lifecycle/lock-lifecycle-types'
import {
  awaitDifferentInFlightWork,
  createInFlightLifecycleTracker,
  getCoalescedInFlightPromise,
} from '@/lib/wallet/lifecycle/lifecycle-in-flight-tracker'
import { shouldSkipRailLifecycleResetForLockPhase } from '@/lib/wallet/lifecycle/rail-lifecycle-lock-phase'
import {
  LIFECYCLE_LOAD_ERROR_FALLBACK,
  userFacingLifecycleErrorMessage,
} from '@/lib/shared/utils'
import {
  createSessionStartTimeout,
  isSessionStartTimeoutError,
  raceSessionStart,
  SessionStartTimeoutError,
} from '@/lib/wallet/lifecycle/session-start-timeout'

export type { ArkadeLoadLifecycleSnapshot, ArkadeLoadParams } from '@/lib/wallet/lifecycle/arkade-load-lifecycle-types'

let snapshot: ArkadeLoadLifecycleSnapshot = {
  loadPhase: 'not-configured',
  networkMode: null,
  errorMessage: null,
}

let lastOpenedSessionKey: string | null = null
let lastLoadedAccountId: string | null = null

const arkadeSessionReuseState: ArkadeSessionReuseState = {
  get lastOpenedSessionKey() {
    return lastOpenedSessionKey
  },
  setLastOpenedSessionKey(key) {
    lastOpenedSessionKey = key
  },
}

const listeners = new Set<(next: ArkadeLoadLifecycleSnapshot) => void>()
const inFlightLoadTracker = createInFlightLifecycleTracker()
let lastLoadParams: ArkadeLoadParams | null = null
let loadGeneration = 0
let cancelArkadeSessionStartTimeout: (() => void) | null = null

function arkadeLoadWasSuperseded(generation: number): boolean {
  return generation !== loadGeneration
}

function clearArkadeSessionStartTimeout(): void {
  cancelArkadeSessionStartTimeout?.()
  cancelArkadeSessionStartTimeout = null
}

function loadKey(params: ArkadeLoadParams): string {
  return `${params.walletId}:${params.networkMode}`
}

function notifyListeners(): void {
  const current = getArkadeLoadLifecycleSnapshot()
  for (const listener of listeners) {
    listener(current)
  }
}

function setSnapshot(next: ArkadeLoadLifecycleSnapshot): void {
  snapshot = next
  notifyListeners()
}

async function runPostOpenArkadeMaintenance(
  worker: Awaited<ReturnType<typeof getArkadeWorker>>,
  networkMode: ArkadeSupportedNetworkMode,
): Promise<void> {
  try {
    const pendingResult = await worker.finalizePendingTransactions()
    reportUnmatchedPendingPayment(
      pendingResult.unmatchedPendingCount ?? 0,
      pendingResult.unmatchedPendingSats ?? 0,
      pendingResult.unmatchedPendingArkTxids ?? [],
    )
  } catch (err) {
    console.warn('Arkade finalizePendingTransactions failed after session open', err)
  }

  if (!isArkadeDelegatorConfigured(networkMode)) {
    return
  }

  try {
    const delegateResult = await worker.delegateSpendableVtxos()
    if (delegateResult.failed > 0 && delegateResult.errorMessage != null) {
      console.warn(
        'Arkade delegateSpendableVtxos failed after session open',
        delegateResult.errorMessage,
      )
    }
  } catch (err) {
    console.warn('Arkade delegateSpendableVtxos failed after session open', err)
  }
}

async function runArkadeSessionOpenBody(params: {
  walletId: number
  networkMode: ArkadeSupportedNetworkMode
  isStillCurrent: () => boolean
}): Promise<{ arkadeAccountId: string }> {
  const { walletId, networkMode } = params
  const abandonIf = () => !params.isStillCurrent()

  await ensureSecretsChannel()
  if (abandonIf()) return { arkadeAccountId: '' }
  await ensureArkadeEncryptedSecretsHost()
  if (abandonIf()) return { arkadeAccountId: '' }
  const encrypted = await getWalletSecretsEncrypted(getDatabase(), walletId)
  if (abandonIf()) return { arkadeAccountId: '' }

  const account = await findActiveArkadeAccountSummary({
    walletId,
    networkMode,
    encryptedPayload: encrypted.payload,
  })
  const hadPersistedAccount = account != null

  if (abandonIf() || useWalletStore.getState().activeWalletId !== walletId) {
    return { arkadeAccountId: account?.id ?? '' }
  }

  if (account != null) {
    const reusedAccountId = await tryReuseExistingArkadeSession({
      walletId,
      networkMode,
      account,
      sessionReuseState: arkadeSessionReuseState,
    })
    if (abandonIf()) return { arkadeAccountId: '' }
    if (reusedAccountId != null) {
      return { arkadeAccountId: reusedAccountId }
    }
  }

  try {
    const { worker, account: activeAccount, openResult } =
      await openFreshArkadeWorkerSession({
        walletId,
        networkMode,
        encrypted,
        account,
        hadPersistedAccount,
        abandonIf,
      })
    if (abandonIf()) return { arkadeAccountId: '' }

    await hydrateArkadeDashboardAfterSessionOpen({
      worker,
      walletId,
      networkMode,
      arkadeAccountId: activeAccount.id,
      signerMigrationHint: openResult.signerMigrationHint,
      bumperHydrateFellBackToEmpty: openResult.bumperHydrateFellBackToEmpty === true,
      sessionReuseState: arkadeSessionReuseState,
      runPostOpenMaintenance: runPostOpenArkadeMaintenance,
      abandonIf,
    })
    if (abandonIf()) return { arkadeAccountId: '' }
    return { arkadeAccountId: activeAccount.id }
  } catch (error) {
    if (abandonIf()) return { arkadeAccountId: '' }
    throw error
  }
}

function failArkadeSessionStart(networkMode: ArkadeSupportedNetworkMode, error: unknown): never {
  terminateArkadeWorker()
  clearArkadeDashboardStore()
  setSnapshot({
    loadPhase: 'load-error',
    networkMode,
    errorMessage: userFacingLifecycleErrorMessage(error, LIFECYCLE_LOAD_ERROR_FALLBACK),
  })
  throw error
}

/** True when the loaded Arkade rail belongs to this wallet, not a previous session. */
export function arkadeLoadedSessionMatchesWallet(walletId: number): boolean {
  return snapshot.loadPhase === 'loaded' && lastLoadParams?.walletId === walletId
}

/**
 * Forget a loaded Arkade snapshot that belongs to another wallet.
 * In-flight load work is left running so it can notice the wallet change and stop.
 */
export function detachArkadeLoadSnapshotIfDifferentWallet(nextWalletId: number): void {
  if (snapshot.loadPhase === 'not-configured') {
    return
  }
  if (lastLoadParams?.walletId === nextWalletId) {
    return
  }
  lastOpenedSessionKey = null
  lastLoadedAccountId = null
  setSnapshot({ loadPhase: 'not-configured', networkMode: null, errorMessage: null })
}

function abandonArkadeLoadIfActiveWalletChanged(walletId: number): boolean {
  if (useWalletStore.getState().activeWalletId === walletId) {
    return false
  }
  if (snapshot.loadPhase === 'loading' && lastLoadParams?.walletId === walletId) {
    setSnapshot({ loadPhase: 'not-configured', networkMode: null, errorMessage: null })
  }
  return true
}

export function getArkadeLoadLifecycleSnapshot(): ArkadeLoadLifecycleSnapshot {
  return { ...snapshot }
}

export function subscribeArkadeLoadLifecycle(
  listener: (next: ArkadeLoadLifecycleSnapshot) => void,
): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export async function awaitArkadeLoadQuiescence(): Promise<void> {
  await inFlightLoadTracker.awaitQuiescence()
}

/** True when this network's Arkade rail failed to load and should be ignored until network change or retry. */
export function isArkadeLoadFailedForNetwork(networkMode: NetworkMode): boolean {
  const current = getArkadeLoadLifecycleSnapshot()
  return current.loadPhase === 'load-error' && current.networkMode === networkMode
}

/**
 * Clears Arkade load lifecycle after session teardown. Used by {@link closeArkadeSession}
 * so a failed rail does not keep `load-error` / in-flight state from blocking other work.
 */
export function forceResetArkadeLoadLifecycleForTeardown(): void {
  loadGeneration += 1
  clearArkadeSessionStartTimeout()
  lastOpenedSessionKey = null
  lastLoadedAccountId = null
  inFlightLoadTracker.clearCurrent()
  setSnapshot({ loadPhase: 'not-configured', networkMode: null, errorMessage: null })
}

export function syncArkadeLoadLifecycleWithLockPhase(lockPhase: LockLifecyclePhase): void {
  if (
    shouldSkipRailLifecycleResetForLockPhase(
      lockPhase,
      inFlightLoadTracker.getCurrent() != null,
    )
  ) {
    return
  }
  lastOpenedSessionKey = null
  lastLoadedAccountId = null
  setSnapshot({ loadPhase: 'not-configured', networkMode: null, errorMessage: null })
}

export async function orchestrateArkadeLoad(params: ArkadeLoadParams): Promise<void> {
  const { walletId, networkMode } = params

  if (!isArkadeActiveForNetworkMode(networkMode)) {
    const { closeArkadeSession } = await import('@/lib/arkade/arkade-session-service')
    await closeArkadeSession()
    setSnapshot({ loadPhase: 'not-configured', networkMode: null, errorMessage: null })
    return
  }

  if (!isArkadeSupportedNetworkMode(networkMode)) {
    setSnapshot({ loadPhase: 'not-configured', networkMode: null, errorMessage: null })
    return
  }

  if (isArkadeLoadFailedForNetwork(networkMode) && !params.allowRetryFromError) {
    return
  }

  const { allowRetryFromError, ...persistedParams } = params
  void allowRetryFromError

  const key = loadKey(params)
  const coalesced = getCoalescedInFlightPromise(inFlightLoadTracker, key)
  if (coalesced != null) {
    return coalesced
  }
  const afterDifferentWork = await awaitDifferentInFlightWork(inFlightLoadTracker, key)
  if (afterDifferentWork != null) {
    return afterDifferentWork
  }
  if (abandonArkadeLoadIfActiveWalletChanged(walletId)) {
    return
  }

  lastLoadParams = persistedParams
  setSnapshot({ loadPhase: 'loading', networkMode, errorMessage: null })

  return inFlightLoadTracker.begin(key, async () => {
    const generation = loadGeneration
    let sessionStartTimedOut = false
    const sessionStartTimeout = createSessionStartTimeout('Arkade', () => {
      if (arkadeLoadWasSuperseded(generation)) return
      sessionStartTimedOut = true
      loadGeneration += 1
      terminateArkadeWorker()
    })
    cancelArkadeSessionStartTimeout = sessionStartTimeout.cancel
    const isStillCurrent = () => !arkadeLoadWasSuperseded(generation)
    try {
      const { arkadeAccountId } = await raceSessionStart(
        runArkadeSessionOpenBody({
          walletId,
          networkMode,
          isStillCurrent,
        }),
        sessionStartTimeout,
      )
      if (sessionStartTimedOut) {
        failArkadeSessionStart(networkMode, new SessionStartTimeoutError('Arkade'))
      }
      if (!isStillCurrent() || abandonArkadeLoadIfActiveWalletChanged(walletId)) {
        return
      }
      lastLoadedAccountId = arkadeAccountId
      setSnapshot({ loadPhase: 'loaded', networkMode, errorMessage: null })
      configureArkadeSyncForLoadedRail({
        walletId,
        networkMode,
        arkadeAccountId,
      })
      await configureUnilateralExitForLoadedWallet({
        walletId,
        networkMode,
        arkadeAccountId,
      })
      void orchestrateArkadePostLoadSync({
        walletId,
        networkMode,
        arkadeAccountId,
      })
    } catch (error) {
      if (sessionStartTimedOut || isSessionStartTimeoutError(error)) {
        if (arkadeLoadWasSuperseded(generation) && !sessionStartTimedOut) return
        const timeoutError = isSessionStartTimeoutError(error)
          ? error
          : new SessionStartTimeoutError('Arkade')
        failArkadeSessionStart(networkMode, timeoutError)
      }
      if (arkadeLoadWasSuperseded(generation)) {
        return
      }
      const activeWalletChanged = abandonArkadeLoadIfActiveWalletChanged(walletId)
      terminateArkadeWorker()
      if (activeWalletChanged) {
        throw error
      }
      failArkadeSessionStart(networkMode, error)
    } finally {
      if (cancelArkadeSessionStartTimeout === sessionStartTimeout.cancel) {
        cancelArkadeSessionStartTimeout = null
      }
    }
  })
}

export async function orchestrateArkadeRetryLoad(): Promise<void> {
  if (lastLoadParams == null) {
    throw new Error('No Arkade load to retry')
  }
  return orchestrateArkadeLoad({ ...lastLoadParams, allowRetryFromError: true })
}

/** @internal Test-only reset */
export function resetArkadeLoadLifecycleStateForTests(): void {
  loadGeneration = 0
  clearArkadeSessionStartTimeout()
  snapshot = { loadPhase: 'not-configured', networkMode: null, errorMessage: null }
  inFlightLoadTracker.clearCurrent()
  lastLoadParams = null
  lastOpenedSessionKey = null
  lastLoadedAccountId = null
  listeners.clear()
}

/** @internal Test-only access */
export function getLastLoadedArkadeConnectionIdForTests(): string | null {
  return lastLoadedAccountId
}
