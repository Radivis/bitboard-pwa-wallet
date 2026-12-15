import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AddressType, type NetworkMode } from '@/stores/walletStore'
import { BadLocalChainStateError } from '@/lib/shared/bad-local-chain-state-error'

const syncActiveWalletAndUpdateState = vi.fn()
const dismissAbandonedBlockchainScan = vi.fn()
const orchestrateOnchainSave = vi.fn()
const refreshWalletStoreFromLoadedBdk = vi.fn()
const invalidateOnchainDashboardQueries = vi.fn()
const terminateWorker = vi.fn()
const resetSecretsChannel = vi.fn()

const loadSnapshot = { loadPhase: 'loaded' as const, networkMode: 'testnet' as const }
let loadHydration: {
  fullScanDone: boolean
  usedEmptyChainFallback: boolean
} | null = {
  fullScanDone: true,
  usedEmptyChainFallback: false,
}

vi.mock('@/lib/wallet/wallet-utils', () => ({
  syncActiveWalletAndUpdateState: (...args: unknown[]) =>
    syncActiveWalletAndUpdateState(...args),
  dismissAbandonedBlockchainScan: (...args: unknown[]) =>
    dismissAbandonedBlockchainScan(...args),
}))

vi.mock('@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator', () => ({
  getOnchainLoadLifecycleSnapshot: () => loadSnapshot,
  getOnchainLoadHydrationForPostUnlock: () => loadHydration,
}))

vi.mock('@/lib/wallet/lifecycle/onchain-save-lifecycle-orchestrator', () => ({
  configureOnchainSaveForLoadedRail: vi.fn(),
  orchestrateOnchainSave: (...args: unknown[]) => orchestrateOnchainSave(...args),
}))

vi.mock('@/lib/wallet/onchain-bdk-store-sync', () => ({
  refreshWalletStoreFromLoadedBdk: (...args: unknown[]) =>
    refreshWalletStoreFromLoadedBdk(...args),
}))

vi.mock('@/lib/wallet/onchain-dashboard-sync', () => ({
  invalidateOnchainDashboardQueries: (...args: unknown[]) =>
    invalidateOnchainDashboardQueries(...args),
}))

vi.mock('@/stores/cryptoStore', () => ({
  useCryptoStore: {
    getState: () => ({ terminateWorker }),
  },
}))

vi.mock('@/workers/secrets-channel', () => ({
  resetSecretsChannel: (...args: unknown[]) => resetSecretsChannel(...args),
}))

const walletStoreState = {
  walletStatus: 'unlocked' as 'unlocked' | 'locked',
  activeWalletId: 1 as number | null,
  networkMode: 'testnet' as NetworkMode,
  addressType: AddressType.Taproot,
  accountId: 0,
  setWalletStatus: vi.fn(),
}

vi.mock('@/stores/walletStore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/stores/walletStore')>()
  return {
    ...actual,
    useWalletStore: {
      getState: () => walletStoreState,
    },
  }
})

import { isWalletWriterLockHeld } from '@/lib/shared/opfs-writer-lock'
import {
  abandonInFlightOnchainSync,
  abortOnchainSyncAwaitsForTeardown,
  awaitOnchainSyncQuiescence,
  detachInFlightOnchainSyncForWalletReplacement,
  getOnchainSyncLifecycleSnapshot,
  orchestrateOnchainPostUnlockSync,
  orchestrateOnchainSyncThenSave,
  configureOnchainSyncForLoadedRail,
  isOnchainSyncInFlight,
  resetOnchainSyncLifecycleStateForTests,
  syncOnchainSyncLifecycleWithLockPhase,
} from '@/lib/wallet/lifecycle/onchain-sync-lifecycle-orchestrator'

const syncParams = {
  walletId: 1,
  networkMode: 'testnet' as const,
  addressType: AddressType.Taproot,
  accountId: 0,
  syncKind: 'incrementalDashboard' as const,
  useFullScan: false,
  markFullScanDone: false,
}

describe('onchain-sync-lifecycle-orchestrator', () => {
  beforeEach(() => {
    resetOnchainSyncLifecycleStateForTests()
    vi.clearAllMocks()
    loadSnapshot.loadPhase = 'loaded'
    loadSnapshot.networkMode = 'testnet'
    loadHydration = {
      fullScanDone: true,
      usedEmptyChainFallback: false,
    }
    walletStoreState.walletStatus = 'unlocked'
    walletStoreState.activeWalletId = 1
    walletStoreState.networkMode = 'testnet'
    walletStoreState.addressType = AddressType.Taproot
    walletStoreState.accountId = 0
    syncActiveWalletAndUpdateState.mockResolvedValue(undefined)
    orchestrateOnchainSave.mockResolvedValue(undefined)
    refreshWalletStoreFromLoadedBdk.mockResolvedValue(undefined)
  })

  it('skips sync and save when the active wallet is different', async () => {
    walletStoreState.activeWalletId = 2

    await orchestrateOnchainSyncThenSave(syncParams)

    expect(syncActiveWalletAndUpdateState).not.toHaveBeenCalled()
    expect(orchestrateOnchainSave).not.toHaveBeenCalled()
  })

  it('discards a scan when the loaded network changes during sync', async () => {
    syncActiveWalletAndUpdateState.mockImplementation(async () => {
      walletStoreState.networkMode = 'lab'
    })

    await orchestrateOnchainSyncThenSave(syncParams)

    expect(orchestrateOnchainSave).not.toHaveBeenCalled()
    expect(refreshWalletStoreFromLoadedBdk).not.toHaveBeenCalled()
    expect(getOnchainSyncLifecycleSnapshot().syncPhase).toBe('not-configured')
  })

  it('does not surface a scan error after the loaded network changed', async () => {
    syncActiveWalletAndUpdateState.mockImplementation(async () => {
      walletStoreState.networkMode = 'lab'
      throw new Error('connection timeout')
    })

    await orchestrateOnchainSyncThenSave(syncParams)

    expect(orchestrateOnchainSave).not.toHaveBeenCalled()
    expect(refreshWalletStoreFromLoadedBdk).not.toHaveBeenCalled()
    expect(getOnchainSyncLifecycleSnapshot().syncPhase).toBe('not-configured')
  })

  it('clears an in-flight scan snapshot when the wallet locks', async () => {
    let releaseScan!: () => void
    const scanGate = new Promise<void>((resolve) => {
      releaseScan = resolve
    })
    syncActiveWalletAndUpdateState.mockImplementation(() => scanGate)

    const syncPromise = orchestrateOnchainSyncThenSave(syncParams)
    await vi.waitFor(() =>
      expect(getOnchainSyncLifecycleSnapshot().syncPhase).toBe('syncing'),
    )

    syncOnchainSyncLifecycleWithLockPhase('locked')
    expect(getOnchainSyncLifecycleSnapshot().syncPhase).toBe('not-configured')
    expect(isOnchainSyncInFlight()).toBe(true)

    walletStoreState.walletStatus = 'locked'
    releaseScan()
    await syncPromise
    expect(orchestrateOnchainSave).not.toHaveBeenCalled()
    expect(getOnchainSyncLifecycleSnapshot().syncPhase).toBe('not-configured')
  })

  it('does not save or toast when the wallet locks during sync', async () => {
    const onSyncError = vi.fn()
    syncActiveWalletAndUpdateState.mockImplementation(async () => {
      walletStoreState.walletStatus = 'locked'
    })

    await orchestrateOnchainSyncThenSave({ ...syncParams, onSyncError })

    expect(orchestrateOnchainSave).not.toHaveBeenCalled()
    expect(refreshWalletStoreFromLoadedBdk).not.toHaveBeenCalled()
    expect(onSyncError).not.toHaveBeenCalled()
    expect(getOnchainSyncLifecycleSnapshot().syncPhase).toBe('not-configured')
  })

  it('does not save when the active wallet changes during sync', async () => {
    syncActiveWalletAndUpdateState.mockImplementation(async () => {
      walletStoreState.activeWalletId = 2
    })

    await orchestrateOnchainSyncThenSave(syncParams)

    expect(orchestrateOnchainSave).not.toHaveBeenCalled()
    expect(getOnchainSyncLifecycleSnapshot().syncPhase).toBe('not-configured')
  })

  it('sync rejected when load not loaded', async () => {
    loadSnapshot.loadPhase = 'not-configured'

    await expect(orchestrateOnchainSyncThenSave(syncParams)).rejects.toThrow(
      'On-chain sync requires loaded WASM wallet',
    )
  })

  it('sync success syncing to not-syncing before save starts', async () => {
    const phaseOrder: string[] = []
    syncActiveWalletAndUpdateState.mockImplementation(async () => {
      phaseOrder.push(`sync:${getOnchainSyncLifecycleSnapshot().syncPhase}`)
    })
    orchestrateOnchainSave.mockImplementation(async () => {
      phaseOrder.push(`save-start:${getOnchainSyncLifecycleSnapshot().syncPhase}`)
    })

    await orchestrateOnchainSyncThenSave(syncParams)

    expect(phaseOrder).toEqual(['sync:syncing', 'save-start:not-syncing'])
    expect(getOnchainSyncLifecycleSnapshot().syncPhase).toBe('not-syncing')
    expect(orchestrateOnchainSave).toHaveBeenCalled()
  })

  it('sync failure sets sync-error without save', async () => {
    syncActiveWalletAndUpdateState.mockRejectedValue(new Error('esplora down'))

    await expect(orchestrateOnchainSyncThenSave(syncParams)).rejects.toThrow('esplora down')
    expect(getOnchainSyncLifecycleSnapshot().syncPhase).toBe('sync-error')
    expect(orchestrateOnchainSave).not.toHaveBeenCalled()
    expect(refreshWalletStoreFromLoadedBdk).toHaveBeenCalled()
  })

  it('keeps sync-error when the loaded rail is the same descriptor', async () => {
    syncActiveWalletAndUpdateState.mockRejectedValue(new Error('esplora down'))
    await expect(orchestrateOnchainSyncThenSave(syncParams)).rejects.toThrow('esplora down')

    configureOnchainSyncForLoadedRail({
      walletId: 1,
      networkMode: 'testnet',
      addressType: AddressType.Taproot,
      accountId: 0,
    })

    expect(getOnchainSyncLifecycleSnapshot().syncPhase).toBe('sync-error')
    expect(getOnchainSyncLifecycleSnapshot().errorMessage).toContain('esplora down')
  })

  it('drops a sync-error that belongs to a different descriptor', async () => {
    syncActiveWalletAndUpdateState.mockRejectedValue(new Error('esplora down'))
    await expect(orchestrateOnchainSyncThenSave(syncParams)).rejects.toThrow('esplora down')

    configureOnchainSyncForLoadedRail({
      walletId: 1,
      networkMode: 'regtest',
      addressType: AddressType.Taproot,
      accountId: 0,
    })

    expect(getOnchainSyncLifecycleSnapshot()).toEqual({
      syncPhase: 'not-syncing',
      descriptorScope: {
        walletId: 1,
        networkMode: 'regtest',
        addressType: AddressType.Taproot,
        accountId: 0,
      },
      errorMessage: null,
    })
  })

  it('abandon drops an in-flight scan without a sync-error', async () => {
    let rejectSync: (error: unknown) => void = () => {}
    syncActiveWalletAndUpdateState.mockImplementation(
      () =>
        new Promise<void>((_resolve, reject) => {
          rejectSync = reject
        }),
    )
    terminateWorker.mockImplementation(() => {
      rejectSync(new Error('worker terminated'))
    })

    const syncing = orchestrateOnchainSyncThenSave({
      ...syncParams,
      awaitCompletion: false,
      throwOnError: false,
    })
    await vi.waitFor(() =>
      expect(getOnchainSyncLifecycleSnapshot().syncPhase).toBe('syncing'),
    )

    await abandonInFlightOnchainSync()
    await syncing

    expect(terminateWorker).toHaveBeenCalledTimes(1)
    expect(resetSecretsChannel).toHaveBeenCalledTimes(1)
    expect(dismissAbandonedBlockchainScan).toHaveBeenCalledTimes(1)
    expect(getOnchainSyncLifecycleSnapshot().syncPhase).toBe('not-configured')
    expect(refreshWalletStoreFromLoadedBdk).not.toHaveBeenCalled()
    expect(orchestrateOnchainSave).not.toHaveBeenCalled()
  })

  it('detaches an in-flight scan without stopping the worker and skips its save', async () => {
    let releaseScan: () => void = () => {}
    syncActiveWalletAndUpdateState.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          releaseScan = resolve
        }),
    )

    const syncing = orchestrateOnchainSyncThenSave({
      ...syncParams,
      awaitCompletion: false,
      throwOnError: false,
    })
    await vi.waitFor(() =>
      expect(getOnchainSyncLifecycleSnapshot().syncPhase).toBe('syncing'),
    )

    releaseScan()
    detachInFlightOnchainSyncForWalletReplacement()
    await syncing

    expect(terminateWorker).not.toHaveBeenCalled()
    expect(orchestrateOnchainSave).not.toHaveBeenCalled()
    expect(getOnchainSyncLifecycleSnapshot().syncPhase).toBe('not-configured')
  })

  describe('detached scans', () => {
    function pendingScan(): () => void {
      let releaseScan = () => {}
      syncActiveWalletAndUpdateState.mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            releaseScan = resolve
          }),
      )
      return () => releaseScan()
    }

    function startBackgroundSync(params: Partial<typeof syncParams> = {}): Promise<void> {
      return orchestrateOnchainSyncThenSave({
        ...syncParams,
        ...params,
        awaitCompletion: false,
        throwOnError: false,
      })
    }

    it('starts a replacement sync while the detached scan is still running', async () => {
      const releaseDetachedScan = pendingScan()
      const detachedScan = startBackgroundSync()
      await vi.waitFor(() => expect(syncActiveWalletAndUpdateState).toHaveBeenCalledTimes(1))

      detachInFlightOnchainSyncForWalletReplacement()
      walletStoreState.networkMode = 'signet'
      const replacementSync = startBackgroundSync({
        networkMode: 'signet',
        syncKind: 'descriptorSwitch',
      })

      await vi.waitFor(() => expect(syncActiveWalletAndUpdateState).toHaveBeenCalledTimes(2))
      expect(syncActiveWalletAndUpdateState).toHaveBeenLastCalledWith(
        'signet',
        expect.anything(),
      )
      await replacementSync
      expect(orchestrateOnchainSave).toHaveBeenCalledTimes(1)
      expect(orchestrateOnchainSave).toHaveBeenCalledWith(
        expect.objectContaining({ networkMode: 'signet' }),
      )

      releaseDetachedScan()
      await detachedScan
      expect(orchestrateOnchainSave).toHaveBeenCalledTimes(1)
    })

    it('does not join a detached scan that has the same key', async () => {
      const releaseDetachedScan = pendingScan()
      const detachedScan = startBackgroundSync()
      await vi.waitFor(() => expect(syncActiveWalletAndUpdateState).toHaveBeenCalledTimes(1))

      detachInFlightOnchainSyncForWalletReplacement()
      const replacementSync = startBackgroundSync()

      await vi.waitFor(() => expect(syncActiveWalletAndUpdateState).toHaveBeenCalledTimes(2))
      await replacementSync
      expect(orchestrateOnchainSave).toHaveBeenCalledTimes(1)

      releaseDetachedScan()
      await detachedScan
      expect(orchestrateOnchainSave).toHaveBeenCalledTimes(1)
    })

    it('keeps every detached scan abandoned after a later detach', async () => {
      const releaseFirstScan = pendingScan()
      const firstScan = startBackgroundSync()
      await vi.waitFor(() => expect(syncActiveWalletAndUpdateState).toHaveBeenCalledTimes(1))
      detachInFlightOnchainSyncForWalletReplacement()

      const releaseSecondScan = pendingScan()
      const secondScan = startBackgroundSync({ syncKind: 'descriptorSwitch' })
      await vi.waitFor(() => expect(syncActiveWalletAndUpdateState).toHaveBeenCalledTimes(2))
      detachInFlightOnchainSyncForWalletReplacement()

      releaseFirstScan()
      await firstScan
      releaseSecondScan()
      await secondScan

      expect(orchestrateOnchainSave).not.toHaveBeenCalled()
    })
  })

  it('keeps the writer lock until a torn-down save finishes', async () => {
    let releaseSave: () => void = () => {}
    orchestrateOnchainSave.mockReturnValue(
      new Promise<void>((resolve) => {
        releaseSave = resolve
      }),
    )

    const syncing = orchestrateOnchainSyncThenSave({
      ...syncParams,
      awaitCompletion: false,
      throwOnError: false,
    })
    await vi.waitFor(() => {
      expect(orchestrateOnchainSave).toHaveBeenCalled()
    })
    expect(getOnchainSyncLifecycleSnapshot().syncPhase).toBe('not-syncing')

    abortOnchainSyncAwaitsForTeardown()

    expect(isWalletWriterLockHeld()).toBe(true)
    releaseSave()
    await syncing
    expect(isWalletWriterLockHeld()).toBe(false)
    expect(getOnchainSyncLifecycleSnapshot().syncPhase).not.toBe('sync-error')
  })

  it('abandon returns while a scan promise stays pending', async () => {
    syncActiveWalletAndUpdateState.mockImplementation(() => new Promise<void>(() => {}))
    terminateWorker.mockImplementation(() => {})

    const syncing = orchestrateOnchainSyncThenSave({
      ...syncParams,
      awaitCompletion: false,
      throwOnError: false,
    })
    await vi.waitFor(() =>
      expect(getOnchainSyncLifecycleSnapshot().syncPhase).toBe('syncing'),
    )

    await abandonInFlightOnchainSync()
    await awaitOnchainSyncQuiescence()

    expect(getOnchainSyncLifecycleSnapshot().syncPhase).toBe('not-configured')
    expect(orchestrateOnchainSave).not.toHaveBeenCalled()
    void syncing
  })

  it('duplicate sync coalesces', async () => {
    let resolveSync!: () => void
    const syncGate = new Promise<void>((resolve) => {
      resolveSync = resolve
    })
    syncActiveWalletAndUpdateState.mockImplementation(() => syncGate)

    const first = orchestrateOnchainSyncThenSave(syncParams)
    const second = orchestrateOnchainSyncThenSave(syncParams)

    await vi.waitFor(() =>
      expect(getOnchainSyncLifecycleSnapshot().syncPhase).toBe('syncing'),
    )
    resolveSync()
    await Promise.all([first, second])

    expect(syncActiveWalletAndUpdateState).toHaveBeenCalledTimes(1)
  })

  it('sync success does not mutate walletStatus', async () => {
    await orchestrateOnchainSyncThenSave(syncParams)

    expect(walletStoreState.setWalletStatus).not.toHaveBeenCalled()
  })

  it('lab network rejects sync', async () => {
    await expect(
      orchestrateOnchainSyncThenSave({
        ...syncParams,
        networkMode: 'lab',
      }),
    ).rejects.toThrow('On-chain sync is not configured on lab network')
  })

  describe('LIFE-ONC-SYNC-02 postUnlock scan policy', () => {
    const postUnlockParams = {
      walletId: 1,
      networkMode: 'testnet' as const,
      addressType: AddressType.Taproot,
      accountId: 0,
      awaitCompletion: true,
    }

    it('is incremental when fullScanDone and no empty-chain fallback', async () => {
      await orchestrateOnchainPostUnlockSync(postUnlockParams)

      expect(syncActiveWalletAndUpdateState).toHaveBeenCalledWith('testnet', {
        useFullScan: false,
        walletId: 1,
      })
      expect(orchestrateOnchainSave).toHaveBeenCalledWith(
        expect.objectContaining({ markFullScanDone: false }),
      )
    })

    it('full-scans when fullScanDone is false', async () => {
      loadHydration = {
        fullScanDone: false,
        usedEmptyChainFallback: false,
      }

      await orchestrateOnchainPostUnlockSync(postUnlockParams)

      expect(syncActiveWalletAndUpdateState).toHaveBeenCalledWith('testnet', {
        useFullScan: true,
        walletId: 1,
      })
      expect(orchestrateOnchainSave).toHaveBeenCalledWith(
        expect.objectContaining({ markFullScanDone: true }),
      )
    })

    it('full-scans when empty-chain fallback was used', async () => {
      loadHydration = {
        fullScanDone: true,
        usedEmptyChainFallback: true,
      }

      await orchestrateOnchainPostUnlockSync(postUnlockParams)

      expect(syncActiveWalletAndUpdateState).toHaveBeenCalledWith('testnet', {
        useFullScan: true,
        walletId: 1,
      })
      expect(orchestrateOnchainSave).toHaveBeenCalledWith(
        expect.objectContaining({ markFullScanDone: true }),
      )
    })

    it('postUnlock_full_scans_when_hydration_is_missing', async () => {
      loadHydration = null

      await orchestrateOnchainPostUnlockSync(postUnlockParams)

      expect(syncActiveWalletAndUpdateState).toHaveBeenCalledWith('testnet', {
        useFullScan: true,
        walletId: 1,
      })
      expect(orchestrateOnchainSave).toHaveBeenCalledWith(
        expect.objectContaining({ markFullScanDone: true }),
      )
    })
  })

  describe('LIFE-ONC-GUARD-03 BadLocalChainStateError', () => {
    it('sets sync-error with repair-oriented errorMessage', async () => {
      syncActiveWalletAndUpdateState.mockRejectedValue(new BadLocalChainStateError())

      await expect(orchestrateOnchainSyncThenSave(syncParams)).rejects.toBeInstanceOf(
        BadLocalChainStateError,
      )

      const snapshot = getOnchainSyncLifecycleSnapshot()
      expect(snapshot.syncPhase).toBe('sync-error')
      expect(snapshot.errorMessage).toMatch(/Full rescan/i)
    })
  })
})
