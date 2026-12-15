import { useWalletStore } from '@/stores/walletStore'
import { refreshWalletStoreFromLoadedBdk } from '@/lib/wallet/onchain-bdk-store-sync'
import { invalidateOnchainDashboardQueries } from '@/lib/wallet/onchain-dashboard-sync'
import { syncActiveWalletAndUpdateState } from '@/lib/wallet/wallet-utils'
import { walletIsUnlockedOrSyncing } from '@/lib/wallet/wallet-unlocked-status'
import {
  getOnchainLoadHydrationForPostUnlock,
  getOnchainLoadLifecycleSnapshot,
} from '@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator'
import { onchainPostUnlockNeedsFullScan } from '@/lib/wallet/lifecycle/onchain-post-unlock-scan-policy'
import {
  awaitOnchainSaveQuiescence,
  configureOnchainSaveForLoadedRail,
  orchestrateOnchainSave,
} from '@/lib/wallet/lifecycle/onchain-save-lifecycle-orchestrator'
import type { OnchainRailDescriptorScope } from '@/lib/wallet/lifecycle/onchain-rail-types'
import type { LockLifecyclePhase } from '@/lib/wallet/lifecycle/lock-lifecycle-types'
import {
  awaitDifferentInFlightWork,
  createInFlightLifecycleTracker,
  getCoalescedInFlightPromise,
} from '@/lib/wallet/lifecycle/lifecycle-in-flight-tracker'
import { shouldSkipRailLifecycleResetForLockPhase } from '@/lib/wallet/lifecycle/rail-lifecycle-lock-phase'
import { withWalletWriterLock } from '@/lib/shared/opfs-writer-lock'
import {
  abortOnchainSyncAwaitsForTeardown,
  awaitUnlessOnchainSyncIsTornDown,
  isOnchainSyncTornDownError,
  onchainSyncTeardownSignal,
} from '@/lib/wallet/lifecycle/onchain-sync-teardown'
import type {
  OnchainPostUnlockSyncParams,
  OnchainSyncLifecycleSnapshot,
  OnchainSyncParams,
  OnchainSyncThenSaveParams,
} from '@/lib/wallet/lifecycle/onchain-sync-lifecycle-types'
import type { OnchainSaveParams } from '@/lib/wallet/lifecycle/onchain-save-lifecycle-types'
import {
  LIFECYCLE_SYNC_ERROR_FALLBACK,
  userFacingLifecycleErrorMessage,
} from '@/lib/shared/utils'
import { isSyncSupersededError } from '@/lib/shared/wasm-crypto-error'
import {
  currentOnchainSyncAttemptId,
  markStartedOnchainSyncAttemptsAbandoned,
  nextOnchainSyncAttemptId,
  onchainSyncAttemptWasAbandoned,
  resetOnchainSyncAttemptStateForTests,
} from '@/lib/wallet/lifecycle/onchain-sync-attempt'

export type {
  OnchainSyncKind,
  OnchainSyncLifecycleSnapshot,
  OnchainSyncParams,
  OnchainSyncThenSaveParams,
  OnchainPostUnlockSyncParams,
} from '@/lib/wallet/lifecycle/onchain-sync-lifecycle-types'

export { abortOnchainSyncAwaitsForTeardown, awaitOnchainSaveQuiescence }

let snapshot: OnchainSyncLifecycleSnapshot = {
  syncPhase: 'not-configured',
  descriptorScope: null,
  errorMessage: null,
}

const listeners = new Set<(next: OnchainSyncLifecycleSnapshot) => void>()
const inFlightSyncTracker = createInFlightLifecycleTracker()

function syncKey(params: Pick<OnchainSyncParams, 'walletId' | 'networkMode' | 'addressType' | 'accountId' | 'syncKind'>): string {
  return `${params.walletId}:${params.networkMode}:${params.addressType}:${params.accountId}:${params.syncKind}`
}

function descriptorScopeFromParams(
  params: Pick<OnchainSyncParams, 'walletId' | 'networkMode' | 'addressType' | 'accountId'>,
): OnchainRailDescriptorScope {
  return {
    walletId: params.walletId,
    networkMode: params.networkMode,
    addressType: params.addressType,
    accountId: params.accountId,
  }
}

function notifyListeners(): void {
  const current = getOnchainSyncLifecycleSnapshot()
  for (const listener of listeners) {
    listener(current)
  }
}

function setSnapshot(next: OnchainSyncLifecycleSnapshot): void {
  snapshot = next
  notifyListeners()
}

function assertCanStartOnchainSync(params: OnchainSyncParams): void {
  if (params.networkMode === 'lab') {
    throw new Error('On-chain sync is not configured on lab network')
  }
  if (getOnchainLoadLifecycleSnapshot().loadPhase !== 'loaded') {
    throw new Error('On-chain sync requires loaded WASM wallet')
  }
  const walletStatus = useWalletStore.getState().walletStatus
  if (!walletIsUnlockedOrSyncing(walletStatus)) {
    throw new Error('On-chain sync requires unlocked wallet')
  }
}

function toSaveParams(
  params: OnchainSyncParams,
  syncAttemptId: number,
  teardownSignal: AbortSignal,
): OnchainSaveParams {
  return {
    walletId: params.walletId,
    networkMode: params.networkMode,
    addressType: params.addressType,
    accountId: params.accountId,
    markFullScanDone: params.markFullScanDone,
    descriptorWalletCoordinates: params.descriptorWalletCoordinates,
    teardownSignal,
    shouldSkipPersist: () => onchainSyncAttemptWasAbandoned(syncAttemptId),
  }
}

function onchainSyncTargetsActiveWallet(walletId: number): boolean {
  return useWalletStore.getState().activeWalletId === walletId
}

function onchainSyncMatchesLoadedDescriptor(
  params: Pick<OnchainSyncParams, 'walletId' | 'networkMode' | 'addressType' | 'accountId'>,
): boolean {
  const state = useWalletStore.getState()
  return (
    state.activeWalletId === params.walletId &&
    state.networkMode === params.networkMode &&
    state.addressType === params.addressType &&
    state.accountId === params.accountId
  )
}

/** Lock ends the session. A scan that settles afterwards must not toast or save. */
function onchainSyncStillForUnlockedDescriptor(
  params: Pick<OnchainSyncParams, 'walletId' | 'networkMode' | 'addressType' | 'accountId'>,
): boolean {
  if (!onchainSyncMatchesLoadedDescriptor(params)) return false
  return walletIsUnlockedOrSyncing(useWalletStore.getState().walletStatus)
}

function clearOnchainSyncSnapshotIfItBelongsToWallet(walletId: number): void {
  if (snapshot.descriptorScope?.walletId !== walletId) {
    return
  }
  setSnapshot({
    syncPhase: 'not-configured',
    descriptorScope: null,
    errorMessage: null,
  })
}

async function runEsploraSyncBody(
  params: OnchainSyncParams,
  teardownSignal: AbortSignal,
): Promise<void> {
  await awaitUnlessOnchainSyncIsTornDown(
    syncActiveWalletAndUpdateState(params.networkMode, {
      useFullScan: params.useFullScan,
      walletId: params.walletId,
    }),
    teardownSignal,
  )
}

export function getOnchainSyncLifecycleSnapshot(): OnchainSyncLifecycleSnapshot {
  return { ...snapshot }
}

export function subscribeOnchainSyncLifecycle(
  listener: (next: OnchainSyncLifecycleSnapshot) => void,
): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export async function awaitOnchainSyncQuiescence(): Promise<void> {
  await inFlightSyncTracker.awaitQuiescence()
}

function settleAbandonedSyncAttempt(attemptId: number): void {
  if (currentOnchainSyncAttemptId() !== attemptId) return
  clearOnchainSyncSnapshot()
}

function clearOnchainSyncSnapshot(): void {
  setSnapshot({
    syncPhase: 'not-configured',
    descriptorScope: null,
    errorMessage: null,
  })
}

/**
 * A replacement wallet is about to be loaded into WASM. A scan still on the
 * network keeps its HTTP call, is marked abandoned, and does not start a save.
 * It must not hold the slot the replacement wallet's own sync needs.
 * A save that has already started is not aborted here: it keeps the writer lock
 * until the changeset write finishes. A scan whose key matches is not joined either.
 */
export function detachInFlightOnchainSyncForWalletReplacement(): void {
  markStartedOnchainSyncAttemptsAbandoned()
  inFlightSyncTracker.clearCurrent()
}

/**
 * A public Esplora full scan keeps the crypto worker busy until every request returns.
 * Terminating that worker does not reliably settle the main-thread promise, so network
 * switch and lock detach the attempt instead of waiting. The Esplora call itself does
 * not hold the wallet writer lock.
 * Skips worker termination when nothing is syncing, including an in-flight save
 * after a finished scan. Lock still waits for that save. Wallet deletion aborts
 * a stuck scan or changeset export. A descriptor write that has started keeps
 * the writer lock until that write finishes.
 */
export async function abandonInFlightOnchainSync(): Promise<void> {
  if (snapshot.syncPhase !== 'syncing') return
  const inFlightSync = inFlightSyncTracker.getCurrent()
  if (inFlightSync == null) return

  abortOnchainSyncAwaitsForTeardown()
  markStartedOnchainSyncAttemptsAbandoned()
  const { useCryptoStore } = await import('@/stores/cryptoStore')
  const { resetSecretsChannel } = await import('@/workers/secrets-channel')
  const { dismissAbandonedBlockchainScan } = await import('@/lib/wallet/wallet-utils')
  useCryptoStore.getState().terminateWorker()
  resetSecretsChannel()
  dismissAbandonedBlockchainScan()
  inFlightSyncTracker.clearCurrent()
  clearOnchainSyncSnapshot()
  void inFlightSync.promise.catch(() => undefined)
}

/** True while a scan's HTTP call is still running, even if lock cleared the snapshot. */
export function isOnchainSyncInFlight(): boolean {
  return inFlightSyncTracker.getCurrent() != null
}

/** Drop a sync snapshot that still describes a wallet the user has left. */
export function detachOnchainSyncSnapshotIfDifferentWallet(nextWalletId: number): void {
  const scopeWalletId = snapshot.descriptorScope?.walletId
  if (scopeWalletId == null || scopeWalletId === nextWalletId) {
    return
  }
  setSnapshot({
    syncPhase: 'not-configured',
    descriptorScope: null,
    errorMessage: null,
  })
}

function syncSnapshotMatchesDescriptor(scope: OnchainRailDescriptorScope): boolean {
  const current = snapshot.descriptorScope
  if (current == null) return false
  return (
    current.walletId === scope.walletId &&
    current.networkMode === scope.networkMode &&
    current.addressType === scope.addressType &&
    current.accountId === scope.accountId
  )
}

/**
 * A sync-error from the descriptor being left (a public Esplora outage, for
 * example) must not stay on the rail after the loaded descriptor changes.
 * The same descriptor keeps its error so a retry still explains the failure.
 */
export function configureOnchainSyncForLoadedRail(scope: OnchainRailDescriptorScope): void {
  if (scope.networkMode === 'lab') {
    return
  }
  const configuredForThisDescriptor =
    snapshot.syncPhase !== 'not-configured' && syncSnapshotMatchesDescriptor(scope)
  if (configuredForThisDescriptor) {
    return
  }
  setSnapshot({
    syncPhase: 'not-syncing',
    descriptorScope: scope,
    errorMessage: null,
  })
  configureOnchainSaveForLoadedRail(scope)
}

export function syncOnchainSyncLifecycleWithLockPhase(lockPhase: LockLifecyclePhase): void {
  // A locked wallet must not keep `syncing` just because the HTTP call is still
  // open. That snapshot was treated as an active session and hid the unlock dialog.
  if (
    lockPhase !== 'locked' &&
    shouldSkipRailLifecycleResetForLockPhase(
      lockPhase,
      inFlightSyncTracker.getCurrent() != null,
    )
  ) {
    return
  }
  setSnapshot({
    syncPhase: 'not-configured',
    descriptorScope: null,
    errorMessage: null,
  })
}

export async function orchestrateOnchainSyncThenSave(
  params: OnchainSyncThenSaveParams,
): Promise<void> {
  const throwOnError = params.throwOnError ?? params.awaitCompletion !== false
  const key = syncKey(params)

  const coalesced = getCoalescedInFlightPromise(inFlightSyncTracker, key)
  if (coalesced != null) {
    return coalesced
  }
  const afterDifferentWork = await awaitDifferentInFlightWork(inFlightSyncTracker, key)
  if (afterDifferentWork != null) {
    return afterDifferentWork
  }

  return inFlightSyncTracker.begin(key, async () => {
    const teardownSignal = onchainSyncTeardownSignal()
    if (!onchainSyncTargetsActiveWallet(params.walletId)) {
      return
    }
    const attemptId = nextOnchainSyncAttemptId()
    assertCanStartOnchainSync(params)
    const scope = descriptorScopeFromParams(params)
    configureOnchainSyncForLoadedRail(scope)
    setSnapshot({ syncPhase: 'syncing', descriptorScope: scope, errorMessage: null })

    try {
      // Esplora HTTP stays outside the writer lock so a network switch can load
      // another descriptor while a public indexer is stalled.
      await runEsploraSyncBody(params, teardownSignal)
      if (teardownSignal.aborted || onchainSyncAttemptWasAbandoned(attemptId)) {
        settleAbandonedSyncAttempt(attemptId)
        return
      }
      if (!onchainSyncStillForUnlockedDescriptor(params)) {
        clearOnchainSyncSnapshotIfItBelongsToWallet(params.walletId)
        return
      }
      setSnapshot({ syncPhase: 'not-syncing', descriptorScope: scope, errorMessage: null })
      await withWalletWriterLock(async () => {
        if (teardownSignal.aborted || onchainSyncAttemptWasAbandoned(attemptId)) {
          settleAbandonedSyncAttempt(attemptId)
          return
        }
        if (!onchainSyncStillForUnlockedDescriptor(params)) {
          clearOnchainSyncSnapshotIfItBelongsToWallet(params.walletId)
          return
        }
        try {
          // Do not race this against teardown. The save body stops waiting on a
          // stuck export, and it holds the writer lock through the changeset write.
          await orchestrateOnchainSave(toSaveParams(params, attemptId, teardownSignal))
          if (teardownSignal.aborted || onchainSyncAttemptWasAbandoned(attemptId)) {
            settleAbandonedSyncAttempt(attemptId)
            return
          }
        } catch (saveError) {
          if (throwOnError) {
            throw saveError
          }
        }
      })
    } catch (error) {
      if (isOnchainSyncTornDownError(error) || onchainSyncAttemptWasAbandoned(attemptId)) {
        settleAbandonedSyncAttempt(attemptId)
        return
      }
      if (
        !onchainSyncStillForUnlockedDescriptor(params) ||
        isSyncSupersededError(error)
      ) {
        clearOnchainSyncSnapshotIfItBelongsToWallet(params.walletId)
        return
      }
      setSnapshot({
        syncPhase: 'sync-error',
        descriptorScope: scope,
        errorMessage: userFacingLifecycleErrorMessage(error, LIFECYCLE_SYNC_ERROR_FALLBACK),
      })
      if (params.networkMode !== 'lab') {
        try {
          await refreshWalletStoreFromLoadedBdk(params.walletId)
          invalidateOnchainDashboardQueries()
        } catch {
          // Keep prior BDK-local store state when refresh fails.
        }
      }
      params.onSyncError?.(error)
      if (throwOnError) {
        throw error
      }
    }
  })
}

export async function orchestrateOnchainPostUnlockSync(
  params: OnchainPostUnlockSyncParams,
): Promise<void> {
  const awaitCompletion = params.awaitCompletion ?? false
  const hydration = getOnchainLoadHydrationForPostUnlock()
  const useFullScan =
    params.useFullScan ?? onchainPostUnlockNeedsFullScan(hydration)
  const work = orchestrateOnchainSyncThenSave({
    walletId: params.walletId,
    networkMode: params.networkMode,
    addressType: params.addressType,
    accountId: params.accountId,
    syncKind: 'postUnlock',
    useFullScan,
    markFullScanDone: useFullScan,
    onSyncError: params.onSyncError,
    awaitCompletion,
    throwOnError: awaitCompletion,
  })
  if (awaitCompletion) {
    await work
  } else {
    void work
  }
}

/** @internal Test-only reset */
export function resetOnchainSyncLifecycleStateForTests(): void {
  abortOnchainSyncAwaitsForTeardown()
  snapshot = {
    syncPhase: 'not-configured',
    descriptorScope: null,
    errorMessage: null,
  }
  resetOnchainSyncAttemptStateForTests()
  inFlightSyncTracker.clearCurrent()
  listeners.clear()
}
