import { describe, it, expect, beforeEach } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithProviders } from '@/test-utils/test-providers'
import {
  mockCommitLoadedDescriptorWallet,
  mockExportChangeset,
  mockResolveDescriptorWallet,
  mockSetNetworkMode,
  mockUpdateDescriptorWalletChangeset,
  resetSettingsPageTestState,
  walletStoreState,
} from '@/test-utils/settings-page-test-harness'
import { useNetworkModeSelection } from '@/hooks/useNetworkModeSelection'

function NetworkSelectionHarness() {
  const { selectNetwork, unlockDialog } = useNetworkModeSelection()
  return (
    <>
      <button type="button" onClick={() => selectNetwork('testnet')}>
        Testnet
      </button>
      {unlockDialog}
    </>
  )
}

describe('useNetworkModeSelection network switch', () => {
  beforeEach(() => {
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
})
