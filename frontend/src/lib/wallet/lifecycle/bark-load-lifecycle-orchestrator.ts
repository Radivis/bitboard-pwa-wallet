import { getDatabase } from '@/db/database'
import { getWalletSecretsEncrypted } from '@/db/wallet-persistence'
import { isBarkActiveForNetworkMode } from '@/lib/bark/bark-utils'
import { getEsploraUrl } from '@/lib/wallet/bitcoin-utils'
import { isBarkReceiveKeyIndex, type BarkRailNetwork } from '@/lib/wallet/wallet-domain-types'
import { useBarkExitChainNoticeStore } from '@/lib/bark/bark-exit-seizure-notice'
import type { BarkExitNodeSweepVtxoItem } from '@/lib/bark/bark-exit-seizure'
import {
  forceResetBarkSyncLifecycleForTeardown,
  orchestrateBarkPostLoadSync,
  prepareBarkSyncForSessionOpen,
  rememberBarkPersistedSyncTime,
} from '@/lib/wallet/lifecycle/bark-sync-lifecycle-orchestrator'
import { ensureBarkEncryptedSecretsHost } from '@/workers/bark-persistence-channel'
import { getBarkWorker, terminateBarkWorker } from '@/workers/bark-factory'
import { ensureSecretsChannel } from '@/workers/secrets-channel'
import type { NetworkMode } from '@/stores/walletStore'
import type {
  BarkLoadLifecycleSnapshot,
  BarkLoadParams,
} from '@/lib/wallet/lifecycle/bark-load-lifecycle-types'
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

export type { BarkLoadLifecycleSnapshot, BarkLoadParams } from '@/lib/wallet/lifecycle/bark-load-lifecycle-types'

function idleBarkLoadSnapshot(): BarkLoadLifecycleSnapshot {
  return {
    loadPhase: 'not-configured',
    networkMode: null,
    errorMessage: null,
    receiveKeyIndex: null,
  }
}

let snapshot: BarkLoadLifecycleSnapshot = idleBarkLoadSnapshot()

let lastLoadParams: Omit<BarkLoadParams, 'allowRetryFromError'> | null = null

let sessionGeneration = 0
let cancelBarkSessionStartTimeout: (() => void) | null = null

function clearBarkSessionStartTimeout(): void {
  cancelBarkSessionStartTimeout?.()
  cancelBarkSessionStartTimeout = null
}

const listeners = new Set<(next: BarkLoadLifecycleSnapshot) => void>()
const inFlightLoadTracker = createInFlightLifecycleTracker()

function loadKey(params: BarkLoadParams): string {
  return `${params.walletId}:${params.networkMode}`
}

function notifyListeners(): void {
  const current = getBarkLoadLifecycleSnapshot()
  for (const listener of listeners) {
    listener(current)
  }
}

function setSnapshot(next: BarkLoadLifecycleSnapshot): void {
  snapshot = next
  notifyListeners()
}

function bumpSessionGeneration(): void {
  sessionGeneration += 1
}

function stopEmergencyExitAutomation(): void {
  void import('@/lib/bark/bark-emergency-exit-automation')
    .then((automation) => {
      automation.stopBarkEmergencyExitAutomation()
    })
    .catch(() => undefined)
}

function syncEmergencyExitAutomation(walletId: number, networkMode: BarkRailNetwork): void {
  void import('@/lib/bark/bark-emergency-exit-automation')
    .then((automation) => automation.syncBarkEmergencyExitAutomation({ walletId, networkMode }))
    .catch(() => undefined)
}

export function getBarkLoadLifecycleSnapshot(): BarkLoadLifecycleSnapshot {
  return { ...snapshot }
}

export function subscribeBarkLoadLifecycle(
  listener: (next: BarkLoadLifecycleSnapshot) => void,
): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export async function awaitBarkLoadQuiescence(): Promise<void> {
  await inFlightLoadTracker.awaitQuiescence()
}

export function isBarkLoadFailedForNetwork(networkMode: NetworkMode): boolean {
  const current = getBarkLoadLifecycleSnapshot()
  return current.loadPhase === 'load-error' && current.networkMode === networkMode
}

/** Clears Bark load lifecycle after the worker is gone. */
export function forceResetBarkLoadLifecycleForTeardown(): void {
  bumpSessionGeneration()
  clearBarkSessionStartTimeout()
  inFlightLoadTracker.clearCurrent()
  lastLoadParams = null
  setSnapshot(idleBarkLoadSnapshot())
  stopEmergencyExitAutomation()
}

/**
 * Hides the previous wallet's loaded session immediately.
 * In-flight open still finishes, but a generation change stops it from publishing.
 */
export function discardShownBarkLoadForSessionChange(): void {
  bumpSessionGeneration()
  setSnapshot(idleBarkLoadSnapshot())
  stopEmergencyExitAutomation()
}

export function syncBarkLoadLifecycleWithLockPhase(lockPhase: LockLifecyclePhase): void {
  if (
    shouldSkipRailLifecycleResetForLockPhase(
      lockPhase,
      inFlightLoadTracker.getCurrent() != null,
    )
  ) {
    return
  }
  setSnapshot(idleBarkLoadSnapshot())
  stopEmergencyExitAutomation()
}

/** After Generate new address persists a cursor, keep the in-memory index aligned. */
export function rememberBarkReceiveKeyIndex(receiveKeyIndex: number): void {
  if (!isBarkReceiveKeyIndex(receiveKeyIndex)) {
    throw new Error('Bark receive key index is invalid')
  }
  const current = getBarkLoadLifecycleSnapshot()
  if (current.loadPhase !== 'loaded') {
    throw new Error('Bark session is not open')
  }
  setSnapshot({ ...current, receiveKeyIndex })
}

function failBarkSessionStart(networkMode: NetworkMode, error: unknown): never {
  terminateBarkWorker()
  forceResetBarkSyncLifecycleForTeardown()
  stopEmergencyExitAutomation()
  setSnapshot({
    loadPhase: 'load-error',
    networkMode,
    errorMessage: userFacingLifecycleErrorMessage(error, LIFECYCLE_LOAD_ERROR_FALLBACK),
    receiveKeyIndex: null,
  })
  throw error
}

async function openBarkWorkerSession(
  walletId: number,
  networkMode: BarkRailNetwork,
): Promise<{
  receiveKeyIndex: number
  lastSuccessfulSyncAt?: string
  exitNodeSweepVtxoItems: BarkExitNodeSweepVtxoItem[]
}> {
  const worker = getBarkWorker()
  await ensureSecretsChannel()
  await ensureBarkEncryptedSecretsHost()
  const encrypted = await getWalletSecretsEncrypted(getDatabase(), walletId)
  const opened = await worker.openSession({
    walletId,
    encryptedMnemonic: encrypted.mnemonic,
    networkMode,
    ...(networkMode === 'regtest'
      ? { regtestEsploraUrl: getEsploraUrl('regtest') }
      : {}),
  })
  if (!isBarkReceiveKeyIndex(opened.receiveKeyIndex)) {
    throw new Error('Bark session opened without a receive key index')
  }
  return {
    receiveKeyIndex: opened.receiveKeyIndex,
    lastSuccessfulSyncAt: opened.lastSuccessfulSyncAt,
    exitNodeSweepVtxoItems: opened.exitNodeSweepVtxoItems ?? [],
  }
}

export async function orchestrateBarkLoad(params: BarkLoadParams): Promise<void> {
  const { walletId, networkMode } = params

  if (!isBarkActiveForNetworkMode(networkMode)) {
    const { closeBarkSession } = await import('@/lib/bark/bark-session-service')
    forceResetBarkSyncLifecycleForTeardown()
    await closeBarkSession()
    setSnapshot(idleBarkLoadSnapshot())
    return
  }

  if (isBarkLoadFailedForNetwork(networkMode) && !params.allowRetryFromError) {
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

  lastLoadParams = persistedParams

  return inFlightLoadTracker.begin(key, async () => {
    const generation = sessionGeneration
    let sessionStartTimedOut = false
    prepareBarkSyncForSessionOpen(networkMode)
    setSnapshot({
      loadPhase: 'loading',
      networkMode,
      errorMessage: null,
      receiveKeyIndex: null,
    })
    const sessionStartTimeout = createSessionStartTimeout('Bark', () => {
      if (generation !== sessionGeneration) return
      sessionStartTimedOut = true
      bumpSessionGeneration()
      terminateBarkWorker()
    })
    cancelBarkSessionStartTimeout = sessionStartTimeout.cancel
    try {
      const opened = await raceSessionStart(
        openBarkWorkerSession(walletId, networkMode),
        sessionStartTimeout,
      )
      if (sessionStartTimedOut) {
        throw new SessionStartTimeoutError('Bark')
      }
      if (generation !== sessionGeneration) {
        return
      }
      setSnapshot({
        loadPhase: 'loaded',
        networkMode,
        errorMessage: null,
        receiveKeyIndex: opened.receiveKeyIndex,
      })
      rememberBarkPersistedSyncTime(opened.lastSuccessfulSyncAt ?? null)
      useBarkExitChainNoticeStore
        .getState()
        .showNotice(walletId, networkMode, opened.exitNodeSweepVtxoItems)
      orchestrateBarkPostLoadSync({ walletId, networkMode })
      syncEmergencyExitAutomation(walletId, networkMode)
    } catch (error) {
      if (sessionStartTimedOut || isSessionStartTimeoutError(error)) {
        if (generation !== sessionGeneration && !sessionStartTimedOut) return
        const timeoutError = isSessionStartTimeoutError(error)
          ? error
          : new SessionStartTimeoutError('Bark')
        failBarkSessionStart(networkMode, timeoutError)
      }
      if (generation !== sessionGeneration) {
        return
      }
      failBarkSessionStart(networkMode, error)
    } finally {
      if (cancelBarkSessionStartTimeout === sessionStartTimeout.cancel) {
        cancelBarkSessionStartTimeout = null
      }
    }
  })
}

export async function orchestrateBarkRetryLoad(): Promise<void> {
  if (lastLoadParams == null) {
    throw new Error('No Bark load to retry')
  }
  return orchestrateBarkLoad({ ...lastLoadParams, allowRetryFromError: true })
}

/** @internal Test-only reset */
export function resetBarkLoadLifecycleStateForTests(): void {
  snapshot = idleBarkLoadSnapshot()
  lastLoadParams = null
  sessionGeneration = 0
  clearBarkSessionStartTimeout()
  inFlightLoadTracker.clearCurrent()
  listeners.clear()
}

/** @internal Test-only snapshot replacement */
export function replaceBarkLoadLifecycleSnapshotForTests(
  next: BarkLoadLifecycleSnapshot,
): void {
  setSnapshot(next)
}
