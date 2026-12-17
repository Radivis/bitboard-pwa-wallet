import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AddressType } from '@/stores/walletStore'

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

const syncActiveWalletAndUpdateState = vi.hoisted(() => vi.fn())
const loadWallet = vi.fn()
const walletState = {
  activeWalletId: 1,
  walletStatus: 'unlocked' as const,
  networkMode: 'signet' as const,
  addressType: AddressType.Taproot,
  accountId: 0,
}

vi.mock('@/workers/crypto-factory', () => ({
  waitForCryptoWorkerHealthy: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/lib/wallet/descriptor-wallet-manager', () => ({
  resolveDescriptorWallet: vi.fn().mockResolvedValue({
    externalDescriptor: 'ext',
    internalDescriptor: 'int',
    changeSet: '{}',
  }),
}))
vi.mock('@/lib/wallet/persisted-chain-mismatch', () => ({
  withPersistedChainMismatchRetry: async (
    operation: (params: unknown) => Promise<unknown>,
    params: unknown,
  ) => {
    await operation(params)
    return { result: true, usedEmptyChainFallback: false }
  },
}))
vi.mock('@/lib/wallet/onchain-bdk-store-sync', () => ({
  refreshWalletStoreFromLoadedBdk: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/lib/wallet/onchain-dashboard-sync', () => ({
  invalidateOnchainDashboardQueries: vi.fn(),
}))
vi.mock('@/stores/sessionStore', () => ({ startAutoLockTimer: vi.fn() }))
vi.mock('@/lib/wallet/wallet-utils', () => ({
  syncActiveWalletAndUpdateState: (...args: unknown[]) =>
    syncActiveWalletAndUpdateState(...args),
}))
vi.mock('@/lib/wallet/lifecycle/onchain-save-lifecycle-orchestrator', () => ({
  configureOnchainSaveForLoadedRail: vi.fn(),
  getOnchainSaveLifecycleSnapshot: () => ({
    savePhase: 'not-configured',
    errorMessage: null,
    descriptorScope: null,
  }),
  orchestrateOnchainSave: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/stores/cryptoStore', () => ({
  useCryptoStore: {
    getState: () => ({ loadWallet, getCurrentAddress: vi.fn().mockResolvedValue('tb1q') }),
  },
}))
vi.mock('@/stores/walletStore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/stores/walletStore')>()
  return {
    ...actual,
    useWalletStore: {
      getState: () => ({
        ...walletState,
        setWalletStatus: vi.fn(),
        setBalance: vi.fn(),
        setTransactions: vi.fn(),
        setCurrentAddress: vi.fn(),
        setLastSyncTime: vi.fn(),
        commitLoadedDescriptorWallet: vi.fn(),
      }),
    },
  }
})

import {
  getOnchainLoadLifecycleSnapshot,
  orchestrateOnchainLoad,
  publishCommittedOnchainDescriptorSwitch,
  resetOnchainLoadLifecycleStateForTests,
} from '@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator'
import {
  orchestrateOnchainSyncThenSave,
  resetOnchainSyncLifecycleStateForTests,
} from '@/lib/wallet/lifecycle/onchain-sync-lifecycle-orchestrator'

const signetScope = {
  walletId: 1,
  networkMode: 'signet' as const,
  addressType: AddressType.Taproot,
  accountId: 0,
}

/**
 * The load suite mocks the sync orchestrator, and the sync suite mocks the load
 * snapshot. This file keeps both real so an aborted load and the following sync
 * share one snapshot.
 */
describe('on-chain sync after an aborted load', () => {
  beforeEach(() => {
    resetOnchainLoadLifecycleStateForTests()
    resetOnchainSyncLifecycleStateForTests()
    vi.clearAllMocks()
    loadWallet.mockResolvedValue(true)
    syncActiveWalletAndUpdateState.mockResolvedValue(undefined)
  })

  it('syncs the committed network after a lab load was aborted before commit', async () => {
    await orchestrateOnchainLoad({ ...signetScope, clearLastSyncTime: false })

    const labSwitch = new AbortController()
    loadWallet.mockImplementationOnce(async () => {
      labSwitch.abort()
      return true
    })
    await orchestrateOnchainLoad({
      ...signetScope,
      networkMode: 'lab',
      clearLastSyncTime: false,
      signal: labSwitch.signal,
    })
    expect(getOnchainLoadLifecycleSnapshot().loadPhase).toBe('not-configured')

    publishCommittedOnchainDescriptorSwitch(signetScope)

    await orchestrateOnchainSyncThenSave({
      ...signetScope,
      syncKind: 'descriptorSwitch',
      useFullScan: false,
      markFullScanDone: false,
    })

    expect(syncActiveWalletAndUpdateState).toHaveBeenCalledWith('signet', expect.anything())
  })
})
