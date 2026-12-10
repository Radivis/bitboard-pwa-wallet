import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AddressType } from '@/stores/walletStore'
import { TEST_ENCRYPTED_MNEMONIC } from '@/test-utils/signing-load-mocks'

vi.mock('@/db/database', async (importOriginal) =>
  (await import('@/test-utils/signing-load-mocks')).databaseModuleWithStubConnection(
    importOriginal,
  ),
)

vi.mock('@/db/wallet-persistence', async (importOriginal) =>
  (await import('@/test-utils/signing-load-mocks')).walletPersistenceModuleWithTestMnemonic(
    importOriginal,
  ),
)

const waitForCryptoWorkerHealthy = vi.fn()
const resolveDescriptorWallet = vi.fn()
const withPersistedChainMismatchRetry = vi.fn()
const refreshWalletStoreFromLoadedBdk = vi.fn()
const invalidateOnchainDashboardQueries = vi.fn()
const startAutoLockTimer = vi.fn()
const orchestrateOnchainSave = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))

const loadWallet = vi.fn()
const getCurrentAddress = vi.fn()
const setWalletStatus = vi.fn()
const setBalance = vi.fn()
const setTransactions = vi.fn()
const setCurrentAddress = vi.fn()
const setLastSyncTime = vi.fn()
const commitLoadedDescriptorWallet = vi.fn()
const walletState = {
  activeWalletId: 1 as number | null,
}

vi.mock('@/workers/crypto-factory', () => ({
  waitForCryptoWorkerHealthy: (...args: unknown[]) => waitForCryptoWorkerHealthy(...args),
}))

vi.mock('@/lib/wallet/descriptor-wallet-manager', () => ({
  resolveDescriptorWallet: (...args: unknown[]) => resolveDescriptorWallet(...args),
}))

vi.mock('@/lib/wallet/persisted-chain-mismatch', () => ({
  withPersistedChainMismatchRetry: (...args: unknown[]) =>
    withPersistedChainMismatchRetry(...args),
}))

vi.mock('@/lib/wallet/onchain-bdk-store-sync', () => ({
  refreshWalletStoreFromLoadedBdk: (...args: unknown[]) =>
    refreshWalletStoreFromLoadedBdk(...args),
}))

vi.mock('@/lib/wallet/onchain-dashboard-sync', () => ({
  invalidateOnchainDashboardQueries: (...args: unknown[]) =>
    invalidateOnchainDashboardQueries(...args),
}))

vi.mock('@/stores/sessionStore', () => ({
  startAutoLockTimer: (...args: unknown[]) => startAutoLockTimer(...args),
}))

vi.mock('@/stores/cryptoStore', () => ({
  useCryptoStore: {
    getState: () => ({
      loadWallet,
      getCurrentAddress,
    }),
  },
}))

vi.mock('@/stores/walletStore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/stores/walletStore')>()
  return {
    ...actual,
    useWalletStore: {
      getState: () => ({
        activeWalletId: walletState.activeWalletId,
        setWalletStatus,
        setBalance,
        setTransactions,
        setCurrentAddress,
        setLastSyncTime,
        commitLoadedDescriptorWallet,
      }),
    },
  }
})

vi.mock('@/lib/wallet/lifecycle/onchain-sync-lifecycle-orchestrator', () => ({
  configureOnchainSyncForLoadedRail: vi.fn(),
  detachInFlightOnchainSyncForWalletReplacement: vi.fn(),
  getOnchainSyncLifecycleSnapshot: () => ({
    syncPhase: 'not-configured',
    descriptorScope: null,
  }),
}))

vi.mock('@/lib/wallet/lifecycle/onchain-save-lifecycle-orchestrator', () => ({
  getOnchainSaveLifecycleSnapshot: () => ({
    savePhase: 'not-configured',
    errorMessage: null,
    descriptorScope: null,
  }),
  orchestrateOnchainSave: (...args: unknown[]) => orchestrateOnchainSave(...args),
}))

import {
  detachOnchainLoadSnapshotIfDifferentWallet,
  getOnchainLoadHydrationForPostUnlock,
  getOnchainLoadLifecycleSnapshot,
  getOnchainWasmDescriptorScope,
  markOnchainRailLoadedAfterExternalHydration,
  noteOnchainWasmDescriptorScope,
  orchestrateOnchainLoad,
  orchestrateOnchainRetryLoad,
  outgoingChangesetPersistScope,
  resetOnchainLoadLifecycleStateForTests,
  subscribeOnchainLoadLifecycle,
  syncOnchainLoadLifecycleWithLockPhase,
} from '@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator'
import {
  configureOnchainSyncForLoadedRail,
  detachInFlightOnchainSyncForWalletReplacement,
} from '@/lib/wallet/lifecycle/onchain-sync-lifecycle-orchestrator'
import { getOnchainRailSnapshot } from '@/lib/wallet/lifecycle/onchain-rail-snapshot'

const loadParams = {
  walletId: 1,
  networkMode: 'testnet' as const,
  addressType: AddressType.Taproot,
  accountId: 0,
  clearLastSyncTime: true,
}

describe('onchain-load-lifecycle-orchestrator', () => {
  beforeEach(() => {
    resetOnchainLoadLifecycleStateForTests()
    vi.clearAllMocks()
    waitForCryptoWorkerHealthy.mockResolvedValue(undefined)
    resolveDescriptorWallet.mockResolvedValue({
      externalDescriptor: 'ext',
      internalDescriptor: 'int',
      changeSet: '{}',
    })
    withPersistedChainMismatchRetry.mockImplementation(async (operation, params) => {
      await operation(params)
      return { result: true, usedEmptyChainFallback: false }
    })
    getCurrentAddress.mockResolvedValue('tb1qtest')
    refreshWalletStoreFromLoadedBdk.mockResolvedValue(undefined)
    startAutoLockTimer.mockReturnValue(undefined)
    walletState.activeWalletId = 1
  })

  it('initial snapshot is all not-configured', () => {
    expect(getOnchainLoadLifecycleSnapshot()).toEqual({
      loadPhase: 'not-configured',
      networkMode: null,
      errorMessage: null,
    })
    expect(getOnchainRailSnapshot()).toEqual({
      loadPhase: 'not-configured',
      syncPhase: 'not-configured',
      savePhase: 'not-configured',
    })
  })

  it('orchestrateOnchainLoad transitions loading to loaded', async () => {
    const phases: string[] = []
    subscribeOnchainLoadLifecycle((next) => phases.push(next.loadPhase))

    await orchestrateOnchainLoad(loadParams)

    expect(phases).toContain('loading')
    expect(getOnchainLoadLifecycleSnapshot()).toEqual({
      loadPhase: 'loaded',
      networkMode: 'testnet',
      errorMessage: null,
    })
  })

  it('loaded implies commitLoadedDescriptorWallet and refreshWalletStoreFromLoadedBdk called', async () => {
    await orchestrateOnchainLoad(loadParams)

    expect(withPersistedChainMismatchRetry).toHaveBeenCalledWith(
      loadWallet,
      expect.objectContaining({
        externalDescriptor: 'ext',
        internalDescriptor: 'int',
        encryptedMnemonic: TEST_ENCRYPTED_MNEMONIC,
        addressType: AddressType.Taproot,
        accountId: 0,
        useEmptyChain: false,
      }),
    )
    expect(commitLoadedDescriptorWallet).toHaveBeenCalledWith({
      networkMode: 'testnet',
      addressType: AddressType.Taproot,
      accountId: 0,
    })
    expect(refreshWalletStoreFromLoadedBdk).toHaveBeenCalled()
    expect(invalidateOnchainDashboardQueries).toHaveBeenCalled()
    expect(setWalletStatus).toHaveBeenCalledWith('unlocked')
    expect(setLastSyncTime).toHaveBeenCalledWith(null)
    expect(startAutoLockTimer).toHaveBeenCalled()
  })

  it('abandons the in-flight sync attempt before loading a replacement wallet', async () => {
    const detach = vi.mocked(detachInFlightOnchainSyncForWalletReplacement)

    await orchestrateOnchainLoad(loadParams)

    expect(detach).toHaveBeenCalledTimes(1)
    expect(detach.mock.invocationCallOrder[0]).toBeLessThan(
      withPersistedChainMismatchRetry.mock.invocationCallOrder[0],
    )
  })

  it('does not persist a destination load that was aborted before it finished', async () => {
    const switchAbortController = new AbortController()
    withPersistedChainMismatchRetry.mockImplementationOnce(async () => {
      switchAbortController.abort()
      return { result: true, usedEmptyChainFallback: false }
    })

    await orchestrateOnchainLoad({ ...loadParams, signal: switchAbortController.signal })

    expect(commitLoadedDescriptorWallet).not.toHaveBeenCalled()
    expect(orchestrateOnchainSave).not.toHaveBeenCalled()
    expect(getOnchainWasmDescriptorScope()).toEqual({
      walletId: 1,
      networkMode: 'testnet',
      addressType: AddressType.Taproot,
      accountId: 0,
    })
    expect(
      outgoingChangesetPersistScope({
        walletId: 1,
        networkMode: 'signet',
        addressType: AddressType.Taproot,
        accountId: 0,
      }),
    ).toBeNull()
    expect(getOnchainLoadLifecycleSnapshot().loadPhase).toBe('not-configured')
  })

  it('retries an aborted load without the aborted signal', async () => {
    const switchAbortController = new AbortController()
    withPersistedChainMismatchRetry.mockImplementationOnce(async () => {
      switchAbortController.abort()
      return { result: true, usedEmptyChainFallback: false }
    })
    await orchestrateOnchainLoad({
      ...loadParams,
      networkMode: 'lab',
      clearLastSyncTime: false,
      signal: switchAbortController.signal,
    })
    expect(commitLoadedDescriptorWallet).not.toHaveBeenCalled()

    await orchestrateOnchainRetryLoad()

    expect(commitLoadedDescriptorWallet).toHaveBeenCalledWith({
      networkMode: 'lab',
      addressType: AddressType.Taproot,
      accountId: 0,
    })
    expect(getOnchainLoadLifecycleSnapshot().loadPhase).toBe('loaded')
  })

  it('keeps the load snapshot loaded when a lab switch aborts after commit', async () => {
    const switchAbortController = new AbortController()
    startAutoLockTimer.mockImplementationOnce(() => {
      switchAbortController.abort()
    })

    await orchestrateOnchainLoad({
      ...loadParams,
      networkMode: 'lab',
      clearLastSyncTime: false,
      signal: switchAbortController.signal,
    })

    expect(commitLoadedDescriptorWallet).toHaveBeenCalledWith({
      networkMode: 'lab',
      addressType: AddressType.Taproot,
      accountId: 0,
    })
    expect(getOnchainLoadLifecycleSnapshot()).toEqual({
      loadPhase: 'loaded',
      networkMode: 'lab',
      errorMessage: null,
    })
    expect(configureOnchainSyncForLoadedRail).not.toHaveBeenCalled()
    expect(
      outgoingChangesetPersistScope({
        walletId: 1,
        networkMode: 'testnet',
        addressType: AddressType.Taproot,
        accountId: 0,
      }),
    ).toEqual({
      walletId: 1,
      networkMode: 'lab',
      addressType: AddressType.Taproot,
      accountId: 0,
    })
  })

  it('records the loaded destination when an aborted load throws after WASM holds it', async () => {
    const switchAbortController = new AbortController()
    noteOnchainWasmDescriptorScope({
      walletId: 1,
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
    })
    getCurrentAddress.mockImplementation(async () => {
      switchAbortController.abort()
      throw new Error('address failed')
    })

    await orchestrateOnchainLoad({ ...loadParams, signal: switchAbortController.signal })

    expect(commitLoadedDescriptorWallet).not.toHaveBeenCalled()
    expect(getOnchainWasmDescriptorScope()).toEqual({
      walletId: 1,
      networkMode: 'testnet',
      addressType: AddressType.Taproot,
      accountId: 0,
    })
    expect(
      outgoingChangesetPersistScope({
        walletId: 1,
        networkMode: 'signet',
        addressType: AddressType.Taproot,
        accountId: 0,
      }),
    ).toBeNull()
    expect(getOnchainLoadLifecycleSnapshot().loadPhase).toBe('not-configured')
  })

  it('keeps the previous descriptor when an aborted load throws before WASM is replaced', async () => {
    const switchAbortController = new AbortController()
    noteOnchainWasmDescriptorScope({
      walletId: 1,
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
    })
    withPersistedChainMismatchRetry.mockImplementationOnce(async () => {
      switchAbortController.abort()
      throw new Error('wasm load failed')
    })

    await orchestrateOnchainLoad({ ...loadParams, signal: switchAbortController.signal })

    expect(getOnchainWasmDescriptorScope()).toEqual({
      walletId: 1,
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
    })
    expect(
      outgoingChangesetPersistScope({
        walletId: 1,
        networkMode: 'signet',
        addressType: AddressType.Taproot,
        accountId: 0,
      }),
    ).toEqual({
      walletId: 1,
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
    })
  })

  it('persists a destination network after its load phase completed', () => {
    noteOnchainWasmDescriptorScope({
      walletId: 1,
      networkMode: 'testnet',
      addressType: AddressType.Taproot,
      accountId: 0,
    })

    expect(
      outgoingChangesetPersistScope({
        walletId: 1,
        networkMode: 'signet',
        addressType: AddressType.Taproot,
        accountId: 0,
      }),
    ).toEqual({
      walletId: 1,
      networkMode: 'testnet',
      addressType: AddressType.Taproot,
      accountId: 0,
    })
  })

  it('persists the initial network when no destination load replaced it', () => {
    expect(
      outgoingChangesetPersistScope({
        walletId: 1,
        networkMode: 'signet',
        addressType: AddressType.Taproot,
        accountId: 0,
      }),
    ).toEqual({
      walletId: 1,
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
    })
  })

  it('loads the new wallet after the previous on-chain load fails in flight', async () => {
    let rejectPreviousLoad: (error: Error) => void = () => {}
    let markPreviousLoadStarted: () => void = () => {}
    const previousLoadStarted = new Promise<void>((resolve) => {
      markPreviousLoadStarted = resolve
    })
    let loadAttempt = 0
    withPersistedChainMismatchRetry.mockImplementation(async () => {
      loadAttempt += 1
      if (loadAttempt === 1) {
        markPreviousLoadStarted()
        await new Promise<never>((_resolve, reject) => {
          rejectPreviousLoad = reject
        })
      }
      return { result: true, usedEmptyChainFallback: false }
    })

    const previousLoad = orchestrateOnchainLoad(loadParams)
    await previousLoadStarted

    walletState.activeWalletId = 2
    const nextLoad = orchestrateOnchainLoad({ ...loadParams, walletId: 2 })
    rejectPreviousLoad(new Error('wasm load failed'))

    await expect(previousLoad).rejects.toThrow('wasm load failed')
    await nextLoad

    expect(getOnchainLoadLifecycleSnapshot().loadPhase).toBe('loaded')
    expect(withPersistedChainMismatchRetry).toHaveBeenCalledTimes(2)
    expect(commitLoadedDescriptorWallet).toHaveBeenCalledTimes(1)
  })

  it('does not publish address or descriptor when the active wallet changed during load', async () => {
    resolveDescriptorWallet.mockImplementation(async () => {
      walletState.activeWalletId = 2
      return {
        externalDescriptor: 'ext',
        internalDescriptor: 'int',
        changeSet: '{}',
      }
    })

    await orchestrateOnchainLoad(loadParams)

    expect(setCurrentAddress).not.toHaveBeenCalled()
    expect(setBalance).not.toHaveBeenCalled()
    expect(commitLoadedDescriptorWallet).not.toHaveBeenCalled()
    expect(refreshWalletStoreFromLoadedBdk).not.toHaveBeenCalled()
    expect(invalidateOnchainDashboardQueries).not.toHaveBeenCalled()
  })

  it('skips dashboard invalidation when the wallet changed during the balance refresh', async () => {
    refreshWalletStoreFromLoadedBdk.mockImplementation(async () => {
      walletState.activeWalletId = 2
    })

    await orchestrateOnchainLoad(loadParams)

    expect(commitLoadedDescriptorWallet).toHaveBeenCalled()
    expect(invalidateOnchainDashboardQueries).not.toHaveBeenCalled()
  })

  it('clears another wallet load-error so the new wallet can load', async () => {
    withPersistedChainMismatchRetry.mockRejectedValueOnce(new Error('wasm load failed'))
    await expect(orchestrateOnchainLoad(loadParams)).rejects.toThrow('wasm load failed')

    detachOnchainLoadSnapshotIfDifferentWallet(2)
    expect(getOnchainLoadLifecycleSnapshot().loadPhase).toBe('not-configured')

    withPersistedChainMismatchRetry.mockResolvedValue({
      result: true,
      usedEmptyChainFallback: false,
    })
    walletState.activeWalletId = 2
    await orchestrateOnchainLoad({ ...loadParams, walletId: 2 })

    expect(getOnchainLoadLifecycleSnapshot().loadPhase).toBe('loaded')
  })

  it('load failure sets load-error and rethrows', async () => {
    withPersistedChainMismatchRetry.mockRejectedValue(new Error('wasm load failed'))

    await expect(orchestrateOnchainLoad(loadParams)).rejects.toThrow('wasm load failed')
    expect(getOnchainLoadLifecycleSnapshot().loadPhase).toBe('load-error')
  })

  it('does not retry from load-error unless allowRetryFromError is set', async () => {
    withPersistedChainMismatchRetry.mockRejectedValueOnce(new Error('wasm load failed'))
    await expect(orchestrateOnchainLoad(loadParams)).rejects.toThrow('wasm load failed')

    withPersistedChainMismatchRetry.mockResolvedValue({
      result: true,
      usedEmptyChainFallback: false,
    })
    await orchestrateOnchainLoad(loadParams)
    expect(withPersistedChainMismatchRetry).toHaveBeenCalledTimes(1)

    withPersistedChainMismatchRetry.mockClear()
    withPersistedChainMismatchRetry.mockResolvedValue({
      result: true,
      usedEmptyChainFallback: false,
    })
    await orchestrateOnchainLoad({ ...loadParams, allowRetryFromError: true })
    expect(withPersistedChainMismatchRetry).toHaveBeenCalledTimes(1)
    expect(getOnchainLoadLifecycleSnapshot().loadPhase).toBe('loaded')
  })

  it('duplicate orchestrateOnchainLoad coalesces to one in-flight promise', async () => {
    let resolveLoad!: () => void
    const loadGate = new Promise<void>((resolve) => {
      resolveLoad = resolve
    })
    withPersistedChainMismatchRetry.mockImplementation(async () => {
      await loadGate
      return { result: true, usedEmptyChainFallback: false }
    })

    const first = orchestrateOnchainLoad(loadParams)
    const second = orchestrateOnchainLoad(loadParams)

    await vi.waitFor(() =>
      expect(getOnchainLoadLifecycleSnapshot().loadPhase).toBe('loading'),
    )
    resolveLoad()
    await Promise.all([first, second])

    expect(withPersistedChainMismatchRetry).toHaveBeenCalledTimes(1)
    expect(getOnchainLoadLifecycleSnapshot().loadPhase).toBe('loaded')
  })

  it('syncOnchainLoadLifecycleWithLockPhase resets to not-configured', async () => {
    await orchestrateOnchainLoad(loadParams)
    syncOnchainLoadLifecycleWithLockPhase('locked')
    expect(getOnchainLoadLifecycleSnapshot()).toEqual({
      loadPhase: 'not-configured',
      networkMode: null,
      errorMessage: null,
    })
  })

  it('lab network syncPhase stays not-configured when configured', async () => {
    await orchestrateOnchainLoad({
      ...loadParams,
      networkMode: 'lab',
      clearLastSyncTime: false,
    })

    expect(getOnchainRailSnapshot()).toEqual({
      loadPhase: 'loaded',
      syncPhase: 'not-configured',
      savePhase: 'not-saving',
    })
    expect(refreshWalletStoreFromLoadedBdk).not.toHaveBeenCalled()
    expect(setLastSyncTime).not.toHaveBeenCalled()
  })

  it('markOnchainRailLoadedAfterExternalHydration marks loaded and configures sync', () => {
    markOnchainRailLoadedAfterExternalHydration(loadParams)

    expect(getOnchainLoadLifecycleSnapshot()).toEqual({
      loadPhase: 'loaded',
      networkMode: 'testnet',
      errorMessage: null,
    })
    expect(configureOnchainSyncForLoadedRail).toHaveBeenCalledWith({
      walletId: loadParams.walletId,
      networkMode: loadParams.networkMode,
      addressType: loadParams.addressType,
      accountId: loadParams.accountId,
    })
    expect(waitForCryptoWorkerHealthy).not.toHaveBeenCalled()
    expect(resolveDescriptorWallet).not.toHaveBeenCalled()
  })

  it('markOnchainRailLoadedAfterExternalHydration is idempotent when already loaded', () => {
    markOnchainRailLoadedAfterExternalHydration(loadParams)
    vi.clearAllMocks()

    markOnchainRailLoadedAfterExternalHydration(loadParams)

    expect(configureOnchainSyncForLoadedRail).not.toHaveBeenCalled()
  })

  it('LIFE-ONC-SYNC-02 stores fullScanDone and empty-chain fallback for postUnlock', async () => {
    resolveDescriptorWallet.mockResolvedValue({
      externalDescriptor: 'ext',
      internalDescriptor: 'int',
      changeSet: '{}',
      fullScanDone: true,
    })
    withPersistedChainMismatchRetry.mockImplementation(async (operation, params) => {
      await operation(params)
      return { result: true, usedEmptyChainFallback: true }
    })

    await orchestrateOnchainLoad(loadParams)

    expect(getOnchainLoadHydrationForPostUnlock()).toEqual({
      fullScanDone: true,
      usedEmptyChainFallback: true,
    })
  })

  it('markOnchainRailLoadedAfterExternalHydration skips sync configuration on lab', () => {
    markOnchainRailLoadedAfterExternalHydration({
      ...loadParams,
      networkMode: 'lab',
    })

    expect(getOnchainLoadLifecycleSnapshot()).toEqual({
      loadPhase: 'loaded',
      networkMode: 'lab',
      errorMessage: null,
    })
    expect(configureOnchainSyncForLoadedRail).not.toHaveBeenCalled()
  })
})
