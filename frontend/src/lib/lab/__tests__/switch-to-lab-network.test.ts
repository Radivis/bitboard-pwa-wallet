import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AddressType } from '@/stores/walletStore'

const awaitOnchainSyncQuiescence = vi.fn(
  () => new Promise<void>(() => {}),
)
const loadDescriptorWalletWithoutSync = vi.fn().mockResolvedValue(undefined)
const updateDescriptorWalletChangeset = vi.fn().mockResolvedValue(undefined)
const exportChangeset = vi.fn().mockResolvedValue('{"local":"changeset"}')

vi.mock('@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator', () => ({
  awaitOnchainLoadQuiescence: vi.fn().mockResolvedValue(undefined),
  outgoingChangesetPersistScope: (fallback: unknown) => fallback,
  getOnchainLoadLifecycleSnapshot: () => ({
    loadPhase: 'loaded',
    networkMode: 'testnet',
    errorMessage: null,
  }),
}))

const wrapUpRailsBeforeNetworkSwitch = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))

vi.mock('@/lib/wallet/lifecycle/wrap-up-rails-for-network-switch', () => ({
  wrapUpRailsBeforeNetworkSwitch,
}))

vi.mock('@/lib/wallet/lifecycle/onchain-save-lifecycle-orchestrator', () => ({
  awaitOnchainSaveQuiescence: vi.fn().mockResolvedValue(undefined),
  getOnchainSaveLifecycleSnapshot: () => ({
    savePhase: 'not-saving',
    descriptorScope: null,
    errorMessage: null,
  }),
}))

const abandonInFlightOnchainSync = vi.fn().mockResolvedValue(undefined)

vi.mock('@/lib/wallet/lifecycle/onchain-sync-lifecycle-orchestrator', () => ({
  awaitOnchainSyncQuiescence: () => awaitOnchainSyncQuiescence(),
  abandonInFlightOnchainSync: () => abandonInFlightOnchainSync(),
  isOnchainSyncInFlight: () => true,
  getOnchainSyncLifecycleSnapshot: () => ({
    syncPhase: 'syncing',
    descriptorScope: {
      walletId: 7,
      networkMode: 'testnet',
      addressType: 'taproot',
      accountId: 0,
    },
    errorMessage: null,
  }),
}))

vi.mock('@/lib/wallet/wallet-utils', () => ({
  ONCHAIN_BLOCKCHAIN_SCAN_TOAST_ID: 'onchain-blockchain-scan',
  loadDescriptorWalletWithoutSync: (...args: unknown[]) =>
    loadDescriptorWalletWithoutSync(...args),
}))

vi.mock('@/lib/wallet/descriptor-wallet-manager', () => ({
  updateDescriptorWalletChangeset: (...args: unknown[]) =>
    updateDescriptorWalletChangeset(...args),
}))

vi.mock('@/stores/cryptoStore', () => ({
  useCryptoStore: {
    getState: () => ({
      exportChangeset,
    }),
  },
}))

const committedWalletState = vi.hoisted(() => ({ networkMode: 'testnet' as string }))

vi.mock('@/stores/walletStore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/stores/walletStore')>()
  return {
    ...actual,
    useWalletStore: {
      getState: () => ({
        walletStatus: 'unlocked',
        activeWalletId: 7,
        networkMode: committedWalletState.networkMode,
        loadedDescriptorWallet: null,
        addressType: actual.AddressType.Taproot,
        accountId: 0,
        setNetworkMode: vi.fn(),
      }),
    },
  }
})

vi.mock('@/workers/lab-factory', () => ({
  terminateLabWorker: vi.fn(),
}))

vi.mock('@/hooks/useLabChainStateQuery', () => ({
  prefetchLabChainState: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('sonner', () => ({
  toast: {
    dismiss: vi.fn(),
    error: vi.fn(),
  },
}))

import { toast } from 'sonner'
import { switchToLabNetwork } from '@/lib/lab/switch-to-lab-network'
import {
  enqueueNetworkSwitch,
  resetNetworkSwitchQueueForTests,
  startNetworkSwitch,
} from '@/lib/settings/network-switch-abort'
import { useDashboardStore } from '@/stores/dashboardStore'

describe('switchToLabNetwork', () => {
  beforeEach(() => {
    resetNetworkSwitchQueueForTests()
    useDashboardStore.setState({ networkSwitchLoading: null })
    vi.clearAllMocks()
    exportChangeset.mockResolvedValue('{"local":"changeset"}')
    loadDescriptorWalletWithoutSync.mockResolvedValue(undefined)
    updateDescriptorWalletChangeset.mockResolvedValue(undefined)
    wrapUpRailsBeforeNetworkSwitch.mockResolvedValue(undefined)
    committedWalletState.networkMode = 'testnet'
  })

  it('joins a lab switch that is already running', async () => {
    let commitLabLoad = () => {}
    loadDescriptorWalletWithoutSync.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          commitLabLoad = () => {
            committedWalletState.networkMode = 'lab'
            resolve()
          }
        }),
    )
    const labParams = {
      previousNetworkMode: 'testnet' as const,
      walletStatus: 'unlocked' as const,
      addressType: AddressType.Taproot,
      accountId: 0,
    }
    const drawerSwitch = switchToLabNetwork({ ...labParams, signal: startNetworkSwitch() })
    await vi.waitFor(() => expect(loadDescriptorWalletWithoutSync).toHaveBeenCalledTimes(1))

    const labRouteSwitch = switchToLabNetwork(labParams)
    commitLabLoad()

    await expect(drawerSwitch).resolves.toBe(true)
    await expect(labRouteSwitch).resolves.toBe(true)
    expect(loadDescriptorWalletWithoutSync).toHaveBeenCalledTimes(1)
  })

  it('loads lab while an Esplora scan is still in progress', async () => {
    const switchPromise = switchToLabNetwork({
      previousNetworkMode: 'testnet',
      walletStatus: 'unlocked',
      addressType: AddressType.Taproot,
      accountId: 0,
    })

    await expect(
      Promise.race([
        switchPromise.then(() => 'loaded'),
        new Promise((resolve) => {
          setTimeout(() => resolve('blocked'), 300)
        }),
      ]),
    ).resolves.toBe('loaded')

    expect(awaitOnchainSyncQuiescence).not.toHaveBeenCalled()
    expect(abandonInFlightOnchainSync).not.toHaveBeenCalled()
    expect(exportChangeset).toHaveBeenCalled()
    expect(updateDescriptorWalletChangeset).toHaveBeenCalledWith(
      expect.objectContaining({
        walletId: 7,
        network: 'testnet',
        changesetJson: '{"local":"changeset"}',
      }),
    )
    expect(loadDescriptorWalletWithoutSync).toHaveBeenCalledWith(
      expect.objectContaining({ walletId: 7, networkMode: 'lab' }),
    )
  })

  it('aborts the network switch it replaces and does not load lab when a newer switch aborts it', async () => {
    const replacedSwitch = startNetworkSwitch()
    let releaseReplacedSwitch = () => {}
    const replacedTurn = enqueueNetworkSwitch(
      () =>
        new Promise<void>((resolve) => {
          releaseReplacedSwitch = resolve
        }),
    )
    await Promise.resolve()

    const labSwitch = switchToLabNetwork({
      previousNetworkMode: 'testnet',
      walletStatus: 'unlocked',
      addressType: AddressType.Taproot,
      accountId: 0,
    })
    expect(replacedSwitch.aborted).toBe(true)

    const newerSwitch = startNetworkSwitch()
    releaseReplacedSwitch()
    await replacedTurn
    await expect(labSwitch).resolves.toBe(false)

    expect(newerSwitch.aborted).toBe(false)
    expect(loadDescriptorWalletWithoutSync).not.toHaveBeenCalled()
    expect(useDashboardStore.getState().networkSwitchLoading?.signal.aborted).toBe(true)
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('returns false when the lab wallet fails to load', async () => {
    loadDescriptorWalletWithoutSync.mockRejectedValueOnce(new Error('wasm load failed'))

    await expect(
      switchToLabNetwork({
        previousNetworkMode: 'testnet',
        walletStatus: 'unlocked',
        addressType: AddressType.Taproot,
        accountId: 0,
      }),
    ).resolves.toBe(false)

    expect(toast.error).toHaveBeenCalled()
  })

  it('returns false when rail wrap-up fails', async () => {
    wrapUpRailsBeforeNetworkSwitch.mockRejectedValueOnce(new Error('rail wrap-up failed'))

    await expect(
      switchToLabNetwork({
        previousNetworkMode: 'testnet',
        walletStatus: 'unlocked',
        addressType: AddressType.Taproot,
        accountId: 0,
      }),
    ).resolves.toBe(false)

    expect(loadDescriptorWalletWithoutSync).not.toHaveBeenCalled()
    expect(toast.error).toHaveBeenCalled()
  })
})
