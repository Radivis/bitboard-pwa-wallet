import { useWalletStore } from '@/stores/walletStore'
import { useCryptoStore } from '@/stores/cryptoStore'
import { isBenignNoActiveWalletError } from '@/lib/shared/wasm-crypto-error'
import { toBitcoinNetwork } from '@/lib/wallet/bitcoin-utils'
import type { OnchainRailDescriptorScope } from '@/lib/wallet/lifecycle/onchain-rail-types'
import { signingContextForWalletLoad } from '@/lib/wallet/active-wallet-signing-load-params'
import { resolveDescriptorWallet } from '@/lib/wallet/descriptor-wallet-manager'
import { withPersistedChainMismatchRetry } from '@/lib/wallet/persisted-chain-mismatch'
import { refreshWalletStoreFromLoadedBdk } from '@/lib/wallet/onchain-bdk-store-sync'
import { invalidateOnchainDashboardQueries } from '@/lib/wallet/onchain-dashboard-sync'
import { waitForCryptoWorkerHealthy } from '@/workers/crypto-factory'
import type {
  OnchainLoadLifecycleSnapshot,
  OnchainLoadParams,
} from '@/lib/wallet/lifecycle/onchain-load-lifecycle-types'
import type { OnchainLoadHydration } from '@/lib/wallet/lifecycle/onchain-post-unlock-scan-policy'
import type { LockLifecyclePhase } from '@/lib/wallet/lifecycle/lock-lifecycle-types'
import {
  awaitDifferentInFlightWork,
  createInFlightLifecycleTracker,
  getCoalescedInFlightPromise,
} from '@/lib/wallet/lifecycle/lifecycle-in-flight-tracker'
import { shouldSkipRailLifecycleResetForLockPhase } from '@/lib/wallet/lifecycle/rail-lifecycle-lock-phase'
import { configureOnchainSyncForLoadedRail } from '@/lib/wallet/lifecycle/onchain-sync-lifecycle-orchestrator'
import {
  LIFECYCLE_LOAD_ERROR_FALLBACK,
  userFacingLifecycleErrorMessage,
} from '@/lib/shared/utils'

export type { OnchainLoadLifecycleSnapshot, OnchainLoadParams } from '@/lib/wallet/lifecycle/onchain-load-lifecycle-types'
export type { OnchainLoadHydration }

let lastOnchainLoadHydration: OnchainLoadHydration | null = null

/** Captured during WASM load for LIFE-ONC-SYNC-02 postUnlock scan policy. */
export function getOnchainLoadHydrationForPostUnlock(): OnchainLoadHydration | null {
  return lastOnchainLoadHydration
}

/**
 * OnchainLoadLifecycle — WASM descriptor load into crypto worker and wallet store hydration.
 *
 * Does not own Esplora sync (L2: OnchainSyncLifecycle) or changeset persist (L2: OnchainSaveLifecycle).
 */

let snapshot: OnchainLoadLifecycleSnapshot = {
  loadPhase: 'not-configured',
  networkMode: null,
  errorMessage: null,
}

const listeners = new Set<(next: OnchainLoadLifecycleSnapshot) => void>()

const inFlightLoadTracker = createInFlightLifecycleTracker()
let lastLoadParams: OnchainLoadParams | null = null
/** Descriptor actually loaded in WASM, including a switch load that was not committed. */
let wasmDescriptorScope: OnchainRailDescriptorScope | null = null
let abortedSwitchLoadWrapUp: Promise<void> | null = null

export function getOnchainWasmDescriptorScope(): OnchainRailDescriptorScope | null {
  return wasmDescriptorScope
}

export function noteOnchainWasmDescriptorScope(scope: OnchainRailDescriptorScope): void {
  wasmDescriptorScope = scope
}

export function outgoingDescriptorScopeForSwitch(fallback: OnchainRailDescriptorScope): OnchainRailDescriptorScope {
  if (wasmDescriptorScope != null && wasmDescriptorScope.walletId === fallback.walletId) {
    return wasmDescriptorScope
  }
  return fallback
}

/**
 * A superseded switch already loaded this descriptor into WASM. Persist that
 * changeset under its own key and remember the scope so the next switch does
 * not write it onto the previously committed network.
 */
export async function wrapUpAbortedOnchainSwitchLoad(
  scope: OnchainRailDescriptorScope,
): Promise<void> {
  const wrapUp = (async () => {
    noteOnchainWasmDescriptorScope(scope)
    const { orchestrateOnchainSave } = await import(
      '@/lib/wallet/lifecycle/onchain-save-lifecycle-orchestrator'
    )
    try {
      await orchestrateOnchainSave({
        walletId: scope.walletId,
        networkMode: scope.networkMode,
        addressType: scope.addressType,
        accountId: scope.accountId,
        persistChangesetOnly: true,
        descriptorWalletCoordinates: {
          network: toBitcoinNetwork(scope.networkMode),
          addressType: scope.addressType,
          accountId: scope.accountId,
        },
      })
    } catch (error) {
      if (!isBenignNoActiveWalletError(error)) {
        throw error
      }
    }
  })()
  abortedSwitchLoadWrapUp = wrapUp
  try {
    await wrapUp
  } finally {
    if (abortedSwitchLoadWrapUp === wrapUp) {
      abortedSwitchLoadWrapUp = null
    }
  }
}

export async function awaitAbortedOnchainSwitchLoadWrapUp(): Promise<void> {
  await abortedSwitchLoadWrapUp
}

function onchainLoadTargetsActiveWallet(walletId: number): boolean {
  return useWalletStore.getState().activeWalletId === walletId
}

function resetOnchainLoadSnapshot(): void {
  setSnapshot({
    loadPhase: 'not-configured',
    networkMode: null,
    errorMessage: null,
  })
}

function abandonOnchainLoadIfActiveWalletChanged(walletId: number): boolean {
  if (onchainLoadTargetsActiveWallet(walletId)) {
    return false
  }
  if (snapshot.loadPhase === 'loading' && lastLoadParams?.walletId === walletId) {
    resetOnchainLoadSnapshot()
  }
  return true
}

function isOnchainLoadFailedForNetwork(networkMode: OnchainLoadParams['networkMode']): boolean {
  const current = getOnchainLoadLifecycleSnapshot()
  return current.loadPhase === 'load-error' && current.networkMode === networkMode
}

function loadKey(params: OnchainLoadParams): string {
  return `${params.walletId}:${params.networkMode}:${params.addressType}:${params.accountId}`
}

function notifyListeners(): void {
  const current = getOnchainLoadLifecycleSnapshot()
  for (const listener of listeners) {
    listener(current)
  }
}

function setSnapshot(next: OnchainLoadLifecycleSnapshot): void {
  snapshot = next
  notifyListeners()
}

async function runWasmLoad(params: OnchainLoadParams): Promise<void> {
  const { walletId, networkMode, addressType, accountId } = params
  const clearLastSyncTime = params.clearLastSyncTime ?? false

  await waitForCryptoWorkerHealthy()
  if (!onchainLoadTargetsActiveWallet(walletId)) {
    return
  }
  const network = toBitcoinNetwork(networkMode)
  const descriptorWallet = await resolveDescriptorWallet({
    walletId,
    targetNetwork: network,
    targetAddressType: addressType,
    targetAccountId: accountId,
  })
  if (!onchainLoadTargetsActiveWallet(walletId)) {
    return
  }

  const { loadWallet, getCurrentAddress } = useCryptoStore.getState()
  const walletStateBeforeLoad = useWalletStore.getState()
  walletStateBeforeLoad.setCurrentAddress(null)
  walletStateBeforeLoad.setBalance(null)
  walletStateBeforeLoad.setTransactions([])
  if (clearLastSyncTime) {
    walletStateBeforeLoad.setLastSyncTime(null)
  }

  const signingContext = await signingContextForWalletLoad({ walletId, addressType, accountId })
  const { usedEmptyChainFallback } = await withPersistedChainMismatchRetry(loadWallet, {
    externalDescriptor: descriptorWallet.externalDescriptor,
    internalDescriptor: descriptorWallet.internalDescriptor,
    network,
    changesetJson: descriptorWallet.changeSet,
    useEmptyChain: false,
    ...signingContext,
  })
  if (!onchainLoadTargetsActiveWallet(walletId)) {
    return
  }
  lastOnchainLoadHydration = {
    fullScanDone: descriptorWallet.fullScanDone,
    usedEmptyChainFallback,
  }

  const address = await getCurrentAddress()
  if (!onchainLoadTargetsActiveWallet(walletId)) {
    return
  }
  if (params.signal?.aborted) {
    await wrapUpAbortedOnchainSwitchLoad({ walletId, networkMode, addressType, accountId })
    return
  }
  const loadedWalletState = useWalletStore.getState()
  noteOnchainWasmDescriptorScope({ walletId, networkMode, addressType, accountId })
  loadedWalletState.setCurrentAddress(address)
  loadedWalletState.commitLoadedDescriptorWallet({
    networkMode,
    addressType,
    accountId,
  })
  loadedWalletState.setWalletStatus('unlocked')

  if (networkMode !== 'lab') {
    await refreshWalletStoreFromLoadedBdk(walletId)
    if (!onchainLoadTargetsActiveWallet(walletId)) {
      return
    }
    invalidateOnchainDashboardQueries()
  }

  const { startAutoLockTimer } = await import('@/stores/sessionStore')
  startAutoLockTimer(async () => {
    const { orchestrateLock } = await import(
      '@/lib/wallet/lifecycle/lock-lifecycle-orchestrator'
    )
    const { reportWalletSaveBlockingLock } = await import(
      '@/lib/wallet/wallet-save-error-toast'
    )
    try {
      await orchestrateLock()
    } catch (error) {
      reportWalletSaveBlockingLock(error)
    }
  })
}

export function getOnchainLoadLifecycleSnapshot(): OnchainLoadLifecycleSnapshot {
  return { ...snapshot }
}

export function subscribeOnchainLoadLifecycle(
  listener: (next: OnchainLoadLifecycleSnapshot) => void,
): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function syncOnchainLoadLifecycleWithLockPhase(lockPhase: LockLifecyclePhase): void {
  if (
    shouldSkipRailLifecycleResetForLockPhase(
      lockPhase,
      inFlightLoadTracker.getCurrent() != null,
    )
  ) {
    return
  }
  setSnapshot({ loadPhase: 'not-configured', networkMode: null, errorMessage: null })
  lastOnchainLoadHydration = null
}

/** Drop a load snapshot that still describes a wallet the user has left. */
export function detachOnchainLoadSnapshotIfDifferentWallet(nextWalletId: number): void {
  if (snapshot.loadPhase === 'not-configured') {
    return
  }
  if (lastLoadParams?.walletId === nextWalletId) {
    return
  }
  lastOnchainLoadHydration = null
  resetOnchainLoadSnapshot()
}

export async function awaitOnchainLoadQuiescence(): Promise<void> {
  await inFlightLoadTracker.awaitQuiescence()
}

/**
 * Import/create paths hydrate WASM outside orchestrateOnchainLoad. Mark the rail loaded and
 * configure sync/save so dashboard controls (e.g. rail-sync-onchain) appear without a second load.
 */
export function markOnchainRailLoadedAfterExternalHydration(params: OnchainLoadParams): void {
  const current = getOnchainLoadLifecycleSnapshot()
  if (
    current.loadPhase === 'loaded' &&
    current.networkMode === params.networkMode &&
    inFlightLoadTracker.getCurrent() == null
  ) {
    return
  }
  if (inFlightLoadTracker.getCurrent() != null) {
    return
  }

  setSnapshot({ loadPhase: 'loaded', networkMode: params.networkMode, errorMessage: null })
  if (params.networkMode !== 'lab') {
    configureOnchainSyncForLoadedRail({
      walletId: params.walletId,
      networkMode: params.networkMode,
      addressType: params.addressType,
      accountId: params.accountId,
    })
  }
}

export async function orchestrateOnchainLoad(params: OnchainLoadParams): Promise<void> {
  if (isOnchainLoadFailedForNetwork(params.networkMode) && !params.allowRetryFromError) {
    return
  }

  const { allowRetryFromError, ...persistedParams } = params
  void allowRetryFromError
  lastLoadParams = persistedParams

  const key = loadKey(params)
  const coalesced = getCoalescedInFlightPromise(inFlightLoadTracker, key)
  if (coalesced != null) {
    return coalesced
  }
  const afterDifferentWork = await awaitDifferentInFlightWork(inFlightLoadTracker, key)
  if (afterDifferentWork != null) {
    return afterDifferentWork
  }

  return inFlightLoadTracker.begin(key, async () => {
    setSnapshot({
      loadPhase: 'loading',
      networkMode: params.networkMode,
      errorMessage: null,
    })
    try {
      await runWasmLoad(params)
      if (params.signal?.aborted || abandonOnchainLoadIfActiveWalletChanged(params.walletId)) {
        resetOnchainLoadSnapshot()
        return
      }
      setSnapshot({
        loadPhase: 'loaded',
        networkMode: params.networkMode,
        errorMessage: null,
      })
      if (params.networkMode !== 'lab') {
        configureOnchainSyncForLoadedRail({
          walletId: params.walletId,
          networkMode: params.networkMode,
          addressType: params.addressType,
          accountId: params.accountId,
        })
      }
    } catch (error) {
      if (params.signal?.aborted) {
        resetOnchainLoadSnapshot()
        return
      }
      if (abandonOnchainLoadIfActiveWalletChanged(params.walletId)) {
        throw error
      }
      setSnapshot({
        loadPhase: 'load-error',
        networkMode: params.networkMode,
        errorMessage: userFacingLifecycleErrorMessage(error, LIFECYCLE_LOAD_ERROR_FALLBACK),
      })
      throw error
    }
  })
}

export async function orchestrateOnchainRetryLoad(): Promise<void> {
  if (lastLoadParams == null) {
    throw new Error('No on-chain load to retry')
  }
  return orchestrateOnchainLoad({ ...lastLoadParams, allowRetryFromError: true })
}

/** @internal Test-only reset */
export function resetOnchainLoadLifecycleStateForTests(): void {
  snapshot = { loadPhase: 'not-configured', networkMode: null, errorMessage: null }
  inFlightLoadTracker.clearCurrent()
  lastLoadParams = null
  lastOnchainLoadHydration = null
  wasmDescriptorScope = null
  abortedSwitchLoadWrapUp = null
  listeners.clear()
}
