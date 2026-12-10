import { describe, it, expect, beforeEach, vi } from 'vitest'
import { toast } from 'sonner'
import { useWalletStore } from '@/stores/walletStore'
import { useCryptoStore } from '@/stores/cryptoStore'
import {
  resolveDescriptorWallet,
  updateDescriptorWalletChangeset,
} from '@/lib/wallet/descriptor-wallet-manager'
import { switchDescriptorWalletNow } from '@/lib/wallet/settings-switch-wallet'
import {
  getOnchainLoadLifecycleSnapshot,
  getOnchainWasmDescriptorScope,
  noteOnchainWasmDescriptorScope,
  outgoingChangesetPersistScope,
  resetOnchainLoadLifecycleStateForTests,
  wrapUpAbortedOnchainSwitchLoad,
} from '@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator'
import * as onchainSyncOrchestrator from '@/lib/wallet/lifecycle/onchain-sync-lifecycle-orchestrator'
import { resetNetworkSwitchQueueForTests } from '@/lib/settings/network-switch-abort'
import { TEST_ENCRYPTED_MNEMONIC } from '@/test-utils/signing-load-mocks'

const mockSyncLoadedDescriptorWalletWithEsplora = vi.hoisted(() =>
  vi.fn().mockResolvedValue('completed' as const),
)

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

vi.mock('sonner', () => ({
  toast: {
    info: vi.fn(),
    success: vi.fn(),
    error: vi.fn(),
  },
}))

vi.mock('@/stores/walletStore', () => ({
  useWalletStore: {
    getState: vi.fn(),
  },
  NETWORK_LABELS: {
    lab: 'Labnet',
    regtest: 'Regtest',
    signet: 'Signet',
    mutinynet: 'Mutinynet',
    testnet: 'Testnet',
    mainnet: 'Mainnet',
  },
  ADDRESS_TYPE_LABELS: {
    taproot: 'Taproot',
    segwit: 'SegWit',
  },
  getDescriptorWalletLabel: () => 'Label',
}))

vi.mock('@/stores/cryptoStore', () => ({
  useCryptoStore: {
    getState: vi.fn(),
  },
}))

vi.mock('@/lib/wallet/descriptor-wallet-manager', () => ({
  resolveDescriptorWallet: vi.fn(),
  updateDescriptorWalletChangeset: vi.fn(),
}))

vi.mock('@/lib/wallet/wallet-utils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/wallet/wallet-utils')>()
  return {
    ...actual,
    syncLoadedDescriptorWalletWithEsplora: mockSyncLoadedDescriptorWalletWithEsplora,
  }
})

const mockRefreshWalletStoreFromLoadedBdk = vi.hoisted(() =>
  vi.fn().mockResolvedValue(undefined),
)

vi.mock('@/lib/wallet/onchain-bdk-store-sync', () => ({
  refreshWalletStoreFromLoadedBdk: mockRefreshWalletStoreFromLoadedBdk,
}))

vi.mock('@/lib/wallet/onchain-dashboard-sync', () => ({
  invalidateOnchainDashboardQueries: vi.fn(),
}))

const mockShouldSkipOutgoingDescriptorSaveOnSyncError = vi.hoisted(() =>
  vi.fn().mockReturnValue(false),
)

vi.mock('@/lib/wallet/lifecycle/onchain-descriptor-mutation-guard', () => ({
  awaitOnchainQuiescenceBeforeDescriptorMutation: vi.fn().mockResolvedValue(undefined),
  exportChangesetForPersistence: (...args: unknown[]) => mockExportChangeset(...args),
  exportChangesetForPersistenceBypass: (...args: unknown[]) => mockExportChangeset(...args),
  exportChangesetForNetworkSwitch: (...args: unknown[]) => mockExportChangeset(...args),
  shouldSkipOutgoingDescriptorSaveOnSyncError: (...args: unknown[]) =>
    mockShouldSkipOutgoingDescriptorSaveOnSyncError(...args),
}))

vi.mock('@/lib/shared/opfs-writer-lock', () => ({
  withWalletWriterLock: (work: () => Promise<unknown>) => work(),
}))

const mockWrapUpRailsBeforeNetworkSwitch = vi.hoisted(() =>
  vi.fn().mockResolvedValue(undefined),
)
const mockWrapUpOnchainBeforeDescriptorSwitch = vi.hoisted(() =>
  vi.fn().mockResolvedValue(undefined),
)

vi.mock('@/lib/wallet/lifecycle/wrap-up-rails-for-network-switch', () => ({
  wrapUpRailsBeforeNetworkSwitch: (...args: unknown[]) =>
    mockWrapUpRailsBeforeNetworkSwitch(...args),
  wrapUpOnchainBeforeDescriptorSwitch: (...args: unknown[]) =>
    mockWrapUpOnchainBeforeDescriptorSwitch(...args),
}))

const mockSetWalletStatus = vi.fn()
const mockSetCurrentAddress = vi.fn()
const mockCommitLoadedDescriptorWallet = vi.fn()
const mockSetBalance = vi.fn()
const mockSetTransactions = vi.fn()
const mockSetLastSyncTime = vi.fn()
const mockExportChangeset = vi.fn()
const mockLoadWallet = vi.fn()
const mockGetCurrentAddress = vi.fn()

const descriptorWallet = {
  network: 'testnet' as const,
  addressType: 'taproot' as const,
  accountId: 0,
  externalDescriptor: 'ext',
  internalDescriptor: 'int',
  changeSet: '{}',
  fullScanDone: true,
}

describe('switchDescriptorWalletNow', () => {
  beforeEach(() => {
    resetNetworkSwitchQueueForTests()
    resetOnchainLoadLifecycleStateForTests()
    vi.clearAllMocks()
    mockShouldSkipOutgoingDescriptorSaveOnSyncError.mockReturnValue(false)
    mockExportChangeset.mockResolvedValue('{}')
    mockLoadWallet.mockResolvedValue(undefined)
    mockGetCurrentAddress.mockResolvedValue('bc1qtest')

    vi.mocked(useWalletStore.getState).mockReturnValue({
      activeWalletId: 1,
      setWalletStatus: mockSetWalletStatus,
      setCurrentAddress: mockSetCurrentAddress,
      commitLoadedDescriptorWallet: mockCommitLoadedDescriptorWallet,
      setBalance: mockSetBalance,
      setTransactions: mockSetTransactions,
      setLastSyncTime: mockSetLastSyncTime,
    } as ReturnType<typeof useWalletStore.getState>)

    vi.mocked(useCryptoStore.getState).mockReturnValue({
      exportChangeset: mockExportChangeset,
      loadWallet: mockLoadWallet,
      getCurrentAddress: mockGetCurrentAddress,
    } as unknown as ReturnType<typeof useCryptoStore.getState>)

    vi.mocked(resolveDescriptorWallet).mockResolvedValue(descriptorWallet)
    mockSyncLoadedDescriptorWalletWithEsplora.mockResolvedValue('completed')
    vi.mocked(updateDescriptorWalletChangeset).mockResolvedValue(undefined)
  })

  it('detaches the in-flight scan before loadWallet replaces it', async () => {
    const detach = vi.spyOn(onchainSyncOrchestrator, 'detachInFlightOnchainSyncForWalletReplacement')

    await switchDescriptorWalletNow({
      targetNetworkMode: 'testnet',
      targetAddressType: 'taproot',
      targetAccountId: 0,
      currentNetworkMode: 'signet',
      currentAddressType: 'taproot',
      currentAccountId: 0,
    })

    expect(detach).toHaveBeenCalledTimes(1)
    expect(detach.mock.invocationCallOrder[0]).toBeLessThan(
      mockLoadWallet.mock.invocationCallOrder[0],
    )
  })

  it('publishes the on-chain rail as loaded when a live switch commits', async () => {
    await switchDescriptorWalletNow({
      targetNetworkMode: 'testnet',
      targetAddressType: 'taproot',
      targetAccountId: 0,
      currentNetworkMode: 'signet',
      currentAddressType: 'taproot',
      currentAccountId: 0,
    })

    expect(getOnchainLoadLifecycleSnapshot()).toEqual({
      loadPhase: 'loaded',
      networkMode: 'testnet',
      errorMessage: null,
    })
  })

  it('throws when there is no active wallet or session', async () => {
    vi.mocked(useWalletStore.getState).mockReturnValue({
      activeWalletId: null,
      setWalletStatus: mockSetWalletStatus,
      setCurrentAddress: mockSetCurrentAddress,
      commitLoadedDescriptorWallet: mockCommitLoadedDescriptorWallet,
      setBalance: mockSetBalance,
      setTransactions: mockSetTransactions,
      setLastSyncTime: mockSetLastSyncTime,
    } as ReturnType<typeof useWalletStore.getState>)

    await expect(
      switchDescriptorWalletNow({
        targetNetworkMode: 'testnet',
        targetAddressType: 'taproot',
        targetAccountId: 0,
        currentNetworkMode: 'signet',
        currentAddressType: 'taproot',
        currentAccountId: 0,
      }),
    ).rejects.toThrow('Cannot switch descriptor wallet: no active wallet or session')
  })

  it('rejects after toast when resolveDescriptorWallet fails', async () => {
    vi.mocked(resolveDescriptorWallet).mockRejectedValue(
      new Error('resolve failed'),
    )

    await expect(
      switchDescriptorWalletNow({
        targetNetworkMode: 'testnet',
        targetAddressType: 'taproot',
        targetAccountId: 0,
        currentNetworkMode: 'signet',
        currentAddressType: 'taproot',
        currentAccountId: 0,
      }),
    ).rejects.toThrow('resolve failed')

    expect(toast.error).toHaveBeenCalled()
  })

  it('persists the initial network changeset before loading the destination', async () => {
    mockExportChangeset.mockResolvedValue('{"initial":true}')

    await switchDescriptorWalletNow({
      targetNetworkMode: 'signet',
      targetAddressType: 'taproot',
      targetAccountId: 0,
      currentNetworkMode: 'testnet',
      currentAddressType: 'taproot',
      currentAccountId: 0,
    })

    expect(updateDescriptorWalletChangeset).toHaveBeenCalledWith(
      expect.objectContaining({
        walletId: 1,
        network: 'testnet',
        addressType: 'taproot',
        accountId: 0,
        changesetJson: '{"initial":true}',
      }),
    )
    expect(mockExportChangeset.mock.invocationCallOrder[0]).toBeLessThan(
      mockLoadWallet.mock.invocationCallOrder[0],
    )
    expect(mockWrapUpRailsBeforeNetworkSwitch).toHaveBeenCalled()
    expect(mockWrapUpOnchainBeforeDescriptorSwitch).not.toHaveBeenCalled()
  })

  it('does not persist a destination whose load phase has not finished', async () => {
    wrapUpAbortedOnchainSwitchLoad({
      walletId: 1,
      networkMode: 'testnet',
      addressType: 'taproot',
      accountId: 0,
    })

    await switchDescriptorWalletNow({
      targetNetworkMode: 'mutinynet',
      targetAddressType: 'taproot',
      targetAccountId: 0,
      currentNetworkMode: 'signet',
      currentAddressType: 'taproot',
      currentAccountId: 0,
    })

    expect(mockExportChangeset).not.toHaveBeenCalled()
    expect(updateDescriptorWalletChangeset).not.toHaveBeenCalled()
    expect(mockLoadWallet).toHaveBeenCalled()
  })

  it('records a destination that threw after load when the switch was aborted', async () => {
    const switchAbortController = new AbortController()
    noteOnchainWasmDescriptorScope({
      walletId: 1,
      networkMode: 'signet',
      addressType: 'taproot',
      accountId: 0,
    })
    mockLoadWallet.mockImplementation(async () => {
      switchAbortController.abort()
    })
    mockGetCurrentAddress.mockRejectedValue(new Error('address failed'))

    await switchDescriptorWalletNow({
      targetNetworkMode: 'testnet',
      targetAddressType: 'taproot',
      targetAccountId: 0,
      currentNetworkMode: 'signet',
      currentAddressType: 'taproot',
      currentAccountId: 0,
      signal: switchAbortController.signal,
    })

    expect(toast.error).not.toHaveBeenCalled()
    expect(mockCommitLoadedDescriptorWallet).not.toHaveBeenCalled()
    expect(getOnchainWasmDescriptorScope()).toEqual({
      walletId: 1,
      networkMode: 'testnet',
      addressType: 'taproot',
      accountId: 0,
    })
    expect(
      outgoingChangesetPersistScope({
        walletId: 1,
        networkMode: 'signet',
        addressType: 'taproot',
        accountId: 0,
      }),
    ).toBeNull()
  })

  it('persists a destination network after that load phase completed', async () => {
    noteOnchainWasmDescriptorScope({
      walletId: 1,
      networkMode: 'testnet',
      addressType: 'taproot',
      accountId: 0,
    })
    mockExportChangeset.mockResolvedValue('{"destination":true}')

    await switchDescriptorWalletNow({
      targetNetworkMode: 'mutinynet',
      targetAddressType: 'taproot',
      targetAccountId: 0,
      currentNetworkMode: 'signet',
      currentAddressType: 'taproot',
      currentAccountId: 0,
    })

    expect(updateDescriptorWalletChangeset).toHaveBeenCalledWith(
      expect.objectContaining({
        network: 'testnet',
        changesetJson: '{"destination":true}',
      }),
    )
  })

  it('resolves when load and sync succeed (non-lab)', async () => {
    await switchDescriptorWalletNow({
      targetNetworkMode: 'testnet',
      targetAddressType: 'taproot',
      targetAccountId: 0,
      currentNetworkMode: 'signet',
      currentAddressType: 'taproot',
      currentAccountId: 0,
    })

    expect(mockSetBalance).toHaveBeenCalledWith(null)
    expect(mockSetTransactions).toHaveBeenCalledWith([])
    expect(mockSetLastSyncTime).toHaveBeenCalledWith(null)
    expect(mockRefreshWalletStoreFromLoadedBdk).toHaveBeenCalledTimes(1)
    expect(mockSyncLoadedDescriptorWalletWithEsplora).toHaveBeenCalledWith({
      networkMode: 'testnet',
      activeWalletId: 1,
      targetNetwork: 'testnet',
      targetAddressType: 'taproot',
      targetAccountId: 0,
      fullScanNeeded: false,
    })
    expect(mockCommitLoadedDescriptorWallet).toHaveBeenCalledWith({
      networkMode: 'testnet',
      addressType: 'taproot',
      accountId: 0,
    })
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('resolves without success toast when sync fails after load; unlocks for manual retry', async () => {
    mockSyncLoadedDescriptorWalletWithEsplora.mockResolvedValueOnce('syncFailed')

    await expect(
      switchDescriptorWalletNow({
        targetNetworkMode: 'testnet',
        targetAddressType: 'taproot',
        targetAccountId: 0,
        currentNetworkMode: 'signet',
        currentAddressType: 'taproot',
        currentAccountId: 0,
      }),
    ).resolves.toBeUndefined()

    expect(mockSyncLoadedDescriptorWalletWithEsplora).toHaveBeenCalled()
    expect(mockCommitLoadedDescriptorWallet).toHaveBeenCalledWith({
      networkMode: 'testnet',
      addressType: 'taproot',
      accountId: 0,
    })
    const successCalls = vi.mocked(toast.success).mock.calls.map((c) => c[0])
    expect(successCalls.some((m) => String(m).includes('descriptor wallet loaded'))).toBe(
      false,
    )
  })

  it('uses incremental Esplora when target fullScanDone is set, including live network switches', async () => {
    await switchDescriptorWalletNow({
      targetNetworkMode: 'mainnet',
      targetAddressType: 'taproot',
      targetAccountId: 0,
      currentNetworkMode: 'testnet',
      currentAddressType: 'taproot',
      currentAccountId: 0,
    })

    expect(mockSyncLoadedDescriptorWalletWithEsplora).toHaveBeenCalledWith(
      expect.objectContaining({ fullScanNeeded: false }),
    )
  })

  it('full-scans when the target descriptor wallet has not completed a full scan', async () => {
    vi.mocked(resolveDescriptorWallet).mockResolvedValue({
      ...descriptorWallet,
      fullScanDone: false,
    })

    await switchDescriptorWalletNow({
      targetNetworkMode: 'testnet',
      targetAddressType: 'taproot',
      targetAccountId: 0,
      currentNetworkMode: 'signet',
      currentAddressType: 'taproot',
      currentAccountId: 0,
    })

    expect(mockSyncLoadedDescriptorWalletWithEsplora).toHaveBeenCalledWith(
      expect.objectContaining({ fullScanNeeded: true }),
    )
  })

  it('retries load with fresh chain when persisted changeset network mismatches target', async () => {
    mockLoadWallet
      .mockRejectedValueOnce(
        new Error(
          'Wallet error: Network mismatch: loaded testnet4, expected signet',
        ),
      )
      .mockResolvedValueOnce(undefined)

    await switchDescriptorWalletNow({
      targetNetworkMode: 'signet',
      targetAddressType: 'taproot',
      targetAccountId: 0,
      currentNetworkMode: 'testnet',
      currentAddressType: 'taproot',
      currentAccountId: 0,
    })

    expect(mockLoadWallet).toHaveBeenCalledTimes(2)
    expect(mockLoadWallet).toHaveBeenNthCalledWith(1, {
      externalDescriptor: 'ext',
      internalDescriptor: 'int',
      network: 'signet',
      changesetJson: '{}',
      useEmptyChain: false,
      encryptedMnemonic: TEST_ENCRYPTED_MNEMONIC,
      addressType: 'taproot',
      accountId: 0,
    })
    expect(mockLoadWallet).toHaveBeenNthCalledWith(2, {
      externalDescriptor: 'ext',
      internalDescriptor: 'int',
      network: 'signet',
      changesetJson: '{}',
      useEmptyChain: true,
      encryptedMnemonic: TEST_ENCRYPTED_MNEMONIC,
      addressType: 'taproot',
      accountId: 0,
    })
    expect(mockSyncLoadedDescriptorWalletWithEsplora).toHaveBeenCalledWith(
      expect.objectContaining({ fullScanNeeded: true }),
    )
  })

  it('retries load with fresh chain when changeset cannot be loaded and forces full scan', async () => {
    mockLoadWallet
      .mockRejectedValueOnce(new Error('Wallet could not be loaded from changeset'))
      .mockResolvedValueOnce(undefined)

    await switchDescriptorWalletNow({
      targetNetworkMode: 'testnet',
      targetAddressType: 'taproot',
      targetAccountId: 0,
      currentNetworkMode: 'mainnet',
      currentAddressType: 'taproot',
      currentAccountId: 0,
    })

    expect(mockLoadWallet).toHaveBeenCalledTimes(2)
    expect(mockSyncLoadedDescriptorWalletWithEsplora).toHaveBeenCalledWith(
      expect.objectContaining({ fullScanNeeded: true }),
    )
  })

  it('does not run Esplora sync for lab target', async () => {
    await switchDescriptorWalletNow({
      targetNetworkMode: 'lab',
      targetAddressType: 'taproot',
      targetAccountId: 0,
      currentNetworkMode: 'testnet',
      currentAddressType: 'taproot',
      currentAccountId: 0,
    })

    expect(mockSyncLoadedDescriptorWalletWithEsplora).not.toHaveBeenCalled()
    expect(mockCommitLoadedDescriptorWallet).toHaveBeenCalledWith({
      networkMode: 'lab',
      addressType: 'taproot',
      accountId: 0,
    })
    expect(mockSetWalletStatus).toHaveBeenCalledWith('unlocked')
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('persists outgoing changeset when not in sync-error', async () => {
    await switchDescriptorWalletNow({
      targetNetworkMode: 'testnet',
      targetAddressType: 'taproot',
      targetAccountId: 0,
      currentNetworkMode: 'signet',
      currentAddressType: 'taproot',
      currentAccountId: 0,
    })

    expect(mockExportChangeset).toHaveBeenCalled()
    expect(updateDescriptorWalletChangeset).toHaveBeenCalled()
  })

  it('skips outgoing changeset save when sync-error (preserves last good persisted state)', async () => {
    mockShouldSkipOutgoingDescriptorSaveOnSyncError.mockReturnValue(true)

    await switchDescriptorWalletNow({
      targetNetworkMode: 'testnet',
      targetAddressType: 'taproot',
      targetAccountId: 0,
      currentNetworkMode: 'signet',
      currentAddressType: 'taproot',
      currentAccountId: 0,
    })

    expect(mockExportChangeset).not.toHaveBeenCalled()
    expect(updateDescriptorWalletChangeset).not.toHaveBeenCalled()
    expect(mockLoadWallet).toHaveBeenCalled()
    expect(mockSyncLoadedDescriptorWalletWithEsplora).toHaveBeenCalled()
  })

  it('emits address-type phase labels when phaseContext is addressType', async () => {
    const onPhase = vi.fn()
    await switchDescriptorWalletNow({
      targetNetworkMode: 'testnet',
      targetAddressType: 'segwit',
      targetAccountId: 0,
      currentNetworkMode: 'testnet',
      currentAddressType: 'taproot',
      currentAccountId: 0,
      phaseContext: 'addressType',
      onPhase,
    })

    const messages = onPhase.mock.calls.map((c) => String(c[0]))
    expect(messages.some((m) => m.includes('Switching address type'))).toBe(true)
    expect(messages.some((m) => m.includes('Taproot'))).toBe(true)
    expect(messages.some((m) => m.includes('SegWit'))).toBe(true)
    expect(mockWrapUpOnchainBeforeDescriptorSwitch).toHaveBeenCalled()
    expect(mockWrapUpRailsBeforeNetworkSwitch).not.toHaveBeenCalled()
  })
})
