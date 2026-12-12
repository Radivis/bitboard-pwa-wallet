import { describe, it, expect, beforeEach } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithProviders } from '@/test-utils/test-providers'
import {
  mockCommitLoadedDescriptorWallet,
  mockExportChangeset,
  mockLoadWallet,
  mockResolveDescriptorWallet,
  mockSetNetworkMode,
  mockUpdateDescriptorWalletChangeset,
  resetSettingsPageTestState,
  toast,
  walletStoreState,
} from '@/test-utils/settings-page-test-harness'
import { useNetworkModeSelection } from '@/hooks/useNetworkModeSelection'
import { resetOnchainLoadLifecycleStateForTests } from '@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator'
import { resetNetworkSwitchQueueForTests } from '@/lib/settings/network-switch-abort'

function NetworkSelectionHarness() {
  const { selectNetwork, unlockDialog } = useNetworkModeSelection()
  return (
    <>
      <button type="button" onClick={() => selectNetwork('signet')}>
        Signet
      </button>
      <button type="button" onClick={() => selectNetwork('testnet')}>
        Testnet
      </button>
      <button type="button" onClick={() => selectNetwork('mutinynet')}>
        Mutinynet
      </button>
      {unlockDialog}
    </>
  )
}

describe('useNetworkModeSelection network switch', () => {
  beforeEach(() => {
    resetNetworkSwitchQueueForTests()
    resetOnchainLoadLifecycleStateForTests()
    resetSettingsPageTestState()
  })

  it('commits the loaded descriptor wallet after the switch completes', async () => {
    mockExportChangeset.mockResolvedValueOnce('{}')
    const user = userEvent.setup()
    renderWithProviders(<NetworkSelectionHarness />)

    await user.click(screen.getByRole('button', { name: 'Testnet' }))

    await waitFor(() => {
      expect(mockCommitLoadedDescriptorWallet).toHaveBeenCalledWith({
        networkMode: 'testnet',
        addressType: 'taproot',
        accountId: 0,
      })
    })
  })

  it('prompts to unlock when the wallet is locked and does not change network yet', async () => {
    walletStoreState.walletStatus = 'locked'
    const user = userEvent.setup()
    renderWithProviders(<NetworkSelectionHarness />)

    await user.click(screen.getByRole('button', { name: 'Testnet' }))

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument()
    })
    expect(screen.getByRole('heading', { name: 'Unlock Wallet' })).toBeInTheDocument()
    expect(mockSetNetworkMode).not.toHaveBeenCalled()
  })

  it('prompts to unlock when walletStatus is none after reload', async () => {
    walletStoreState.walletStatus = 'none'
    const user = userEvent.setup()
    renderWithProviders(<NetworkSelectionHarness />)

    await user.click(screen.getByRole('button', { name: 'Testnet' }))

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument()
    })
    expect(mockSetNetworkMode).not.toHaveBeenCalled()
  })

  it('calls updateDescriptorWalletChangeset then resolveDescriptorWallet in order', async () => {
    mockExportChangeset.mockResolvedValueOnce('{"last_reveal":{"0":0}}')
    const user = userEvent.setup()
    renderWithProviders(<NetworkSelectionHarness />)

    await user.click(screen.getByRole('button', { name: 'Testnet' }))

    await waitFor(() => {
      expect(mockUpdateDescriptorWalletChangeset).toHaveBeenCalledWith({
        walletId: 1,
        network: 'signet',
        addressType: 'taproot',
        accountId: 0,
        changesetJson: '{"last_reveal":{"0":0}}',
      })
    })
    expect(mockResolveDescriptorWallet).toHaveBeenCalledWith({
      walletId: 1,
      targetNetwork: 'testnet',
      targetAddressType: 'taproot',
      targetAccountId: 0,
    })
    const updateCallOrder = mockUpdateDescriptorWalletChangeset.mock.invocationCallOrder[0]
    const resolveCallOrder = mockResolveDescriptorWallet.mock.invocationCallOrder[0]
    expect(updateCallOrder).toBeLessThan(resolveCallOrder)
  })

  it('saves the initial network and skips an aborted destination load', async () => {
    mockExportChangeset.mockResolvedValue('{"wrapped":true}')
    let releaseFirstLoad = () => {}
    mockLoadWallet.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseFirstLoad = () => resolve(true)
        }),
    )
    const updateCountBefore = mockUpdateDescriptorWalletChangeset.mock.calls.length
    const commitCountBefore = mockCommitLoadedDescriptorWallet.mock.calls.length
    const user = userEvent.setup()
    renderWithProviders(<NetworkSelectionHarness />)

    try {
      await user.click(screen.getByRole('button', { name: 'Testnet' }))
      await waitFor(() => {
        expect(mockLoadWallet).toHaveBeenCalled()
      })

      await user.click(screen.getByRole('button', { name: 'Mutinynet' }))
      releaseFirstLoad()

      await waitFor(() => {
        expect(mockCommitLoadedDescriptorWallet).toHaveBeenCalledWith({
          networkMode: 'mutinynet',
          addressType: 'taproot',
          accountId: 0,
        })
      })
      expect(mockCommitLoadedDescriptorWallet).not.toHaveBeenCalledWith({
        networkMode: 'testnet',
        addressType: 'taproot',
        accountId: 0,
      })
      const signetSaveIndex = mockUpdateDescriptorWalletChangeset.mock.calls.findIndex(
        (call, index) => index >= updateCountBefore && call[0]?.network === 'signet',
      )
      const mutinynetCommitIndex = mockCommitLoadedDescriptorWallet.mock.calls.findIndex(
        (call, index) => index >= commitCountBefore && call[0]?.networkMode === 'mutinynet',
      )
      expect(signetSaveIndex).toBeGreaterThanOrEqual(0)
      expect(mutinynetCommitIndex).toBeGreaterThanOrEqual(commitCountBefore)
      expect(mockUpdateDescriptorWalletChangeset.mock.calls[signetSaveIndex][0]).toEqual(
        expect.objectContaining({
          network: 'signet',
          changesetJson: '{"wrapped":true}',
        }),
      )
      expect(
        mockUpdateDescriptorWalletChangeset.mock.calls.some(
          (call, index) => index >= updateCountBefore && call[0]?.network === 'testnet',
        ),
      ).toBe(false)
      expect(
        mockUpdateDescriptorWalletChangeset.mock.invocationCallOrder[signetSaveIndex],
      ).toBeLessThan(
        mockCommitLoadedDescriptorWallet.mock.invocationCallOrder[mutinynetCommitIndex],
      )
      expect(toast.error).not.toHaveBeenCalled()
    } finally {
      releaseFirstLoad()
      mockLoadWallet.mockReset()
      mockLoadWallet.mockResolvedValue(true)
    }
  })

  it('ignores a second click on the network that is still loading', async () => {
    mockExportChangeset.mockResolvedValue('{"wrapped":true}')
    let releaseFirstLoad = () => {}
    mockLoadWallet.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseFirstLoad = () => resolve(true)
        }),
    )
    const user = userEvent.setup()
    renderWithProviders(<NetworkSelectionHarness />)

    try {
      await user.click(screen.getByRole('button', { name: 'Testnet' }))
      await waitFor(() => {
        expect(mockLoadWallet).toHaveBeenCalled()
      })

      await user.click(screen.getByRole('button', { name: 'Testnet' }))
      releaseFirstLoad()

      await waitFor(() => {
        expect(mockCommitLoadedDescriptorWallet).toHaveBeenCalledWith({
          networkMode: 'testnet',
          addressType: 'taproot',
          accountId: 0,
        })
      })
      const testnetResolves = mockResolveDescriptorWallet.mock.calls.filter(
        (call) => call[0]?.targetNetwork === 'testnet',
      )
      expect(testnetResolves).toHaveLength(1)
      expect(mockLoadWallet).toHaveBeenCalledTimes(1)
    } finally {
      releaseFirstLoad()
      mockLoadWallet.mockReset()
      mockLoadWallet.mockResolvedValue(true)
    }
  })

  it('loads the committed network again when it is selected during a switch', async () => {
    mockExportChangeset.mockResolvedValue('{"wrapped":true}')
    let releaseFirstLoad = () => {}
    mockLoadWallet.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseFirstLoad = () => resolve(true)
        }),
    )
    const user = userEvent.setup()
    renderWithProviders(<NetworkSelectionHarness />)

    try {
      await user.click(screen.getByRole('button', { name: 'Testnet' }))
      await waitFor(() => {
        expect(mockLoadWallet).toHaveBeenCalled()
      })

      await user.click(screen.getByRole('button', { name: 'Signet' }))
      releaseFirstLoad()

      await waitFor(() => {
        expect(mockResolveDescriptorWallet).toHaveBeenCalledWith(
          expect.objectContaining({ targetNetwork: 'signet' }),
        )
      })
      expect(mockCommitLoadedDescriptorWallet).toHaveBeenCalledWith({
        networkMode: 'signet',
        addressType: 'taproot',
        accountId: 0,
      })
      expect(mockCommitLoadedDescriptorWallet).not.toHaveBeenCalledWith({
        networkMode: 'testnet',
        addressType: 'taproot',
        accountId: 0,
      })
      expect(toast.error).not.toHaveBeenCalled()
    } finally {
      releaseFirstLoad()
      mockLoadWallet.mockReset()
      mockLoadWallet.mockResolvedValue(true)
    }
  })
})
