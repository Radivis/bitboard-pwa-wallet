import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithProviders, TEST_MNEMONIC_12 } from '@/test-utils/test-providers'
import { useWalletStore } from '@/stores/walletStore'
import { useNearZeroSecurityStore } from '@/stores/nearZeroSecurityStore'
import { useInfomodeStore } from '@/stores/infomodeStore'

const dbMocks = vi.hoisted(() => ({
  tryLoadNearZeroSessionIntoMemory: vi.fn(),
  revealWalletMnemonic: vi.fn(),
}))

vi.mock('@/db/storage-adapter', () => ({
  sqliteStorage: {
    getItem: async () => null,
    setItem: async () => undefined,
    removeItem: async () => undefined,
  },
}))

vi.mock('@/db/database', () => ({
  ensureSchemaAndDataMigrated: vi.fn().mockResolvedValue(undefined),
  getDatabase: vi.fn().mockReturnValue({}),
}))

vi.mock('@/db/hooks', () => ({
  useWalletNoMnemonicBackupFlag: () => ({ data: false }),
}))

vi.mock('@/db/near-zero-security', () => ({
  tryLoadNearZeroSessionIntoMemory: (...args: unknown[]) =>
    dbMocks.tryLoadNearZeroSessionIntoMemory(...args),
}))

vi.mock('@/db/wallet-no-mnemonic-backup', () => ({
  clearWalletNoMnemonicBackupFlag: vi.fn(),
}))

vi.mock('@/lib/wallet/reveal-wallet-mnemonic', () => ({
  revealWalletMnemonic: (...args: unknown[]) => dbMocks.revealWalletMnemonic(...args),
}))

import { SeedPhraseBackup } from '@/components/wallet/SeedPhraseBackup'

describe('SeedPhraseBackup', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useNearZeroSecurityStore.setState({ active: false })
    useInfomodeStore.setState({ isActive: false, lightbulbSuppressionCue: 0 })
    useWalletStore.setState({ activeWalletId: 1 })
    dbMocks.tryLoadNearZeroSessionIntoMemory.mockResolvedValue(false)
    dbMocks.revealWalletMnemonic.mockResolvedValue(TEST_MNEMONIC_12)
  })

  afterEach(() => {
    useInfomodeStore.setState({ isActive: false, lightbulbSuppressionCue: 0 })
  })

  it('reveals the mnemonic without a password prompt when near-zero is configured in the database', async () => {
    dbMocks.tryLoadNearZeroSessionIntoMemory.mockResolvedValue(true)
    const user = userEvent.setup()
    renderWithProviders(<SeedPhraseBackup />)

    await user.click(screen.getByRole('button', { name: 'Show Seed Phrase' }))

    await waitFor(() => {
      expect(screen.getByText('Your Seed Phrase')).toBeInTheDocument()
    })
    expect(
      screen.queryByRole('heading', { name: 'Enter Bitboard app password' }),
    ).not.toBeInTheDocument()
    expect(dbMocks.revealWalletMnemonic).toHaveBeenCalledTimes(1)
    expect(dbMocks.revealWalletMnemonic).toHaveBeenCalledWith({
      walletDb: {},
      walletId: 1,
    })
    expect(screen.getAllByText('abandon').length).toBeGreaterThan(0)
  })

  it('still prompts for a password when near-zero is not configured', async () => {
    const user = userEvent.setup()
    renderWithProviders(<SeedPhraseBackup />)

    await user.click(screen.getByRole('button', { name: 'Show Seed Phrase' }))

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Enter Bitboard app password' }),
      ).toBeInTheDocument()
    })
    expect(screen.queryByText('Your Seed Phrase')).not.toBeInTheDocument()
    expect(dbMocks.revealWalletMnemonic).not.toHaveBeenCalled()
  })

  it('still prompts for a password when tryLoad returns false even if the in-memory near-zero flag is on', async () => {
    useNearZeroSecurityStore.setState({ active: true })
    dbMocks.tryLoadNearZeroSessionIntoMemory.mockResolvedValue(false)
    const user = userEvent.setup()
    renderWithProviders(<SeedPhraseBackup />)

    await user.click(screen.getByRole('button', { name: 'Show Seed Phrase' }))

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Enter Bitboard app password' }),
      ).toBeInTheDocument()
    })
    expect(screen.queryByText('Your Seed Phrase')).not.toBeInTheDocument()
    expect(dbMocks.revealWalletMnemonic).not.toHaveBeenCalled()
  })

  it('passes the typed password to mnemonic reveal', async () => {
    const user = userEvent.setup()
    renderWithProviders(<SeedPhraseBackup />)

    await user.click(screen.getByRole('button', { name: 'Show Seed Phrase' }))
    await user.type(screen.getByLabelText('Bitboard app password'), 'app-password')
    await user.click(screen.getByRole('button', { name: 'Confirm' }))

    await waitFor(() => {
      expect(screen.getByText('Your Seed Phrase')).toBeInTheDocument()
    })
    expect(dbMocks.revealWalletMnemonic).toHaveBeenCalledWith({
      walletDb: {},
      walletId: 1,
      password: 'app-password',
    })
  })

  it('infomode copy does not assume an app password when near-zero is active', async () => {
    useNearZeroSecurityStore.setState({ active: true })
    useInfomodeStore.setState({ isActive: true })
    const user = userEvent.setup()
    renderWithProviders(<SeedPhraseBackup />)

    await user.click(screen.getByText('Seed Phrase Backup'))

    const explanation = await screen.findByRole('dialog', { name: 'Infomode explanation' })
    expect(explanation).not.toHaveTextContent('after typing your Bitboard app password')
    expect(explanation).toHaveTextContent('near-zero')
  })

  it('infomode copy still mentions the app password when near-zero is off', async () => {
    useInfomodeStore.setState({ isActive: true })
    const user = userEvent.setup()
    renderWithProviders(<SeedPhraseBackup />)

    await user.click(screen.getByText('Seed Phrase Backup'))

    const explanation = await screen.findByRole('dialog', { name: 'Infomode explanation' })
    expect(explanation).toHaveTextContent('after typing your Bitboard app password')
  })
})
