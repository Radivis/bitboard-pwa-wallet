import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { renderWithProviders, TEST_MNEMONIC_12 } from '@/test-utils/test-providers'

const mockFindWalletWithSameMnemonic = vi.hoisted(() => vi.fn())

vi.mock('sonner', () => ({
  toast: {
    error: vi.fn(),
    success: vi.fn(),
  },
}))

vi.mock('@/lib/wallet/mnemonic-already-used', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/wallet/mnemonic-already-used')>()
  return {
    ...actual,
    findWalletWithSameMnemonic: (...args: unknown[]) => mockFindWalletWithSameMnemonic(...args),
  }
})

const mockNavigate = vi.fn()
vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    createFileRoute: (_path: string) => (options: Record<string, unknown>) => ({
      options,
    }),
    useNavigate: () => mockNavigate,
    Link: ({ children, to }: { children: React.ReactNode; to: string }) => (
      <a href={to}>{children}</a>
    ),
  }
})

const mockValidateMnemonic = vi.fn()
const mockImportWalletAndEncryptSecrets = vi.fn()
const mockFullScanWallet = vi.fn()
const mockGetBalance = vi.fn()
const mockGetTransactionList = vi.fn()
vi.mock('@/stores/cryptoStore', () => ({
  useCryptoStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({
      validateMnemonic: mockValidateMnemonic,
      importWalletAndEncryptSecrets: mockImportWalletAndEncryptSecrets,
      fullScanWallet: mockFullScanWallet,
      getBalance: mockGetBalance,
      getTransactionList: mockGetTransactionList,
    }),
}))

const mockSetActiveWallet = vi.fn()
const mockSetWalletStatus = vi.fn()
const mockSetCurrentAddress = vi.fn()
const mockSetBalance = vi.fn()
const mockSetTransactions = vi.fn()
const mockSetLastSyncTime = vi.fn()
const mockCommitLoadedDescriptorWallet = vi.fn()
const mockSetImportInitialSyncErrorMessage = vi.fn()
const walletStoreState = {
  networkMode: 'signet',
  walletStatus: 'unlocked',
  addressType: 'taproot',
  accountId: 0,
  setActiveWallet: mockSetActiveWallet,
  setWalletStatus: mockSetWalletStatus,
  setCurrentAddress: mockSetCurrentAddress,
  setBalance: mockSetBalance,
  setTransactions: mockSetTransactions,
  setLastSyncTime: mockSetLastSyncTime,
  commitLoadedDescriptorWallet: mockCommitLoadedDescriptorWallet,
  setInitialSyncErrorMessage: mockSetImportInitialSyncErrorMessage,
  clearArkadeDashboardState: vi.fn(),
  lockWallet: vi.fn(),
}
vi.mock('@/stores/walletStore', () => ({
  useWalletStore: Object.assign(
    (selector: (storeState: typeof walletStoreState) => unknown) =>
      selector(walletStoreState),
    {
      getState: () => walletStoreState,
    },
  ),
}))

const mockEnsureWalletSecretsSession = vi.fn().mockResolvedValue(undefined)
const mockIsWalletSecretsSessionActive = vi.fn().mockResolvedValue(true)
vi.mock('@/lib/wallet/wallet-secrets-session', () => ({
  ensureWalletSecretsSession: (...args: unknown[]) => mockEnsureWalletSecretsSession(...args),
  isWalletSecretsSessionActive: () => mockIsWalletSecretsSessionActive(),
}))

vi.mock('@/stores/sessionStore', () => ({
  startAutoLockTimer: vi.fn(),
}))

const mockMutateAsync = vi.fn().mockResolvedValue(1)
vi.mock('@/db/database', () => ({
  getDatabase: vi.fn(),
  ensureSchemaAndDataMigrated: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/db/hooks', () => ({
  useAddWallet: () => ({ mutateAsync: mockMutateAsync }),
  useWallets: () => ({ data: [], isLoading: false }),
}))

vi.mock('@/db/query-keys', () => ({
  walletKeys: { all: ['wallet_db', 'wallets'] as const },
}))

vi.mock('@/db/wallet-no-mnemonic-backup', () => ({
  setWalletNoMnemonicBackupFlag: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/db/wallet-persistence', () => ({
  persistNewWalletWithSecrets: vi.fn().mockResolvedValue(1),
}))

vi.mock('@/workers/secrets-channel', () => ({
  ensureSecretsChannel: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/lib/wallet/bitcoin-utils', () => ({
  toBitcoinNetwork: (mode: string) => mode,
}))

const { mockOrchestrateOnchainSetupAfterPersist, mockRetryImportInitialSync } = vi.hoisted(
  () => ({
    mockOrchestrateOnchainSetupAfterPersist: vi.fn().mockResolvedValue(undefined),
    mockRetryImportInitialSync: vi.fn().mockResolvedValue(undefined),
  }),
)

vi.mock('@/lib/wallet/lifecycle/onchain-setup-lifecycle', () => ({
  orchestrateOnchainSetupAfterPersist: mockOrchestrateOnchainSetupAfterPersist,
}))

vi.mock('@/lib/wallet/wallet-utils', () => ({
  retryInitialEsploraSyncWithWalletStatus: mockRetryImportInitialSync,
}))

vi.mock('@/lib/wallet/wallet-sync-error-toast', () => ({
  showInitialSyncFailureToast: vi.fn(),
}))

vi.mock('@/lib/wallet/wallet-query-cache-sync', () => ({
  invalidateWalletRelatedQueriesAndNotifyOtherTabs: vi.fn(),
}))

import { ImportWalletPage } from '@/pages/setup/ImportWalletPage'
import { StoredMnemonicUndecryptableError } from '@/lib/wallet/mnemonic-already-used'

describe('ImportWalletPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers({ shouldAdvanceTime: true })
    mockValidateMnemonic.mockResolvedValue(true)
    mockEnsureWalletSecretsSession.mockResolvedValue(undefined)
    mockIsWalletSecretsSessionActive.mockResolvedValue(true)
    mockFindWalletWithSameMnemonic.mockResolvedValue(null)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('renders mnemonic textarea without inline password fields', () => {
    renderWithProviders(<ImportWalletPage />)
    expect(screen.getByLabelText('Seed Phrase')).toBeInTheDocument()
    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Confirm Password')).not.toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Restore Wallet' }).closest('[data-slot="setup-card-actions"]'),
    ).toHaveClass('items-center')
  })

  it('word count display updates as words are typed', async () => {
    vi.useRealTimers()
    const user = userEvent.setup()
    renderWithProviders(<ImportWalletPage />)

    await user.type(screen.getByLabelText('Seed Phrase'), 'one two three')
    expect(screen.getByText(/3 \//)).toBeInTheDocument()
  })

  it('treats a seed phrase as valid regardless of letter case', async () => {
    vi.useRealTimers()
    const user = userEvent.setup()
    mockValidateMnemonic.mockResolvedValue(true)
    mockImportWalletAndEncryptSecrets.mockResolvedValue({
      encryptedPayload: { ciphertext: new Uint8Array(0), iv: new Uint8Array(12), salt: new Uint8Array(16) },
      encryptedMnemonic: { ciphertext: new Uint8Array(0), iv: new Uint8Array(12), salt: new Uint8Array(16) },
      walletResult: {
        externalDescriptor: 'ext',
        internalDescriptor: 'int',
        firstAddress: 'tb1test',
        changesetJson: '{}',
      },
    })
    renderWithProviders(<ImportWalletPage />)

    const seedPhraseField = screen.getByLabelText('Seed Phrase')
    await user.click(seedPhraseField)
    await user.paste(TEST_MNEMONIC_12.toUpperCase())

    await waitFor(
      () => {
        expect(screen.getByText('Valid mnemonic')).toBeInTheDocument()
      },
      { timeout: 2000 },
    )
    expect(mockValidateMnemonic).toHaveBeenCalledWith(TEST_MNEMONIC_12)
    expect(screen.getByLabelText('Seed Phrase')).toHaveValue(TEST_MNEMONIC_12.toUpperCase())

    await user.click(screen.getByRole('button', { name: 'Restore Wallet' }))

    await waitFor(() => {
      expect(mockImportWalletAndEncryptSecrets).toHaveBeenCalledWith({
        mnemonic: TEST_MNEMONIC_12,
        network: 'signet',
        addressType: 'taproot',
        accountId: 0,
      })
    })
  })

  it('shows Valid mnemonic after debounced validation', async () => {
    vi.useRealTimers()
    const user = userEvent.setup()
    mockValidateMnemonic.mockResolvedValue(true)
    renderWithProviders(<ImportWalletPage />)

    await user.type(screen.getByLabelText('Seed Phrase'), TEST_MNEMONIC_12)

    await waitFor(
      () => {
        expect(screen.getByText('Valid mnemonic')).toBeInTheDocument()
      },
      { timeout: 2000 },
    )
  })

  it('shows Invalid mnemonic for invalid words', async () => {
    vi.useRealTimers()
    const user = userEvent.setup()
    mockValidateMnemonic.mockResolvedValue(false)
    renderWithProviders(<ImportWalletPage />)

    const invalidWords = 'foo bar baz qux quux corge grault garply waldo fred plugh xyzzy'
    await user.type(screen.getByLabelText('Seed Phrase'), invalidWords)

    await waitFor(
      () => {
        expect(screen.getByText('Invalid mnemonic')).toBeInTheDocument()
      },
      { timeout: 2000 },
    )
  })

  it('Restore Wallet disabled until mnemonic valid', () => {
    renderWithProviders(<ImportWalletPage />)
    expect(screen.getByRole('button', { name: 'Restore Wallet' })).toBeDisabled()
  })

  it('Restore Wallet enabled when mnemonic valid', async () => {
    vi.useRealTimers()
    const user = userEvent.setup()
    mockValidateMnemonic.mockResolvedValue(true)
    renderWithProviders(<ImportWalletPage />)

    await user.type(screen.getByLabelText('Seed Phrase'), TEST_MNEMONIC_12)

    await waitFor(
      () => {
        expect(screen.getByText('Valid mnemonic')).toBeInTheDocument()
      },
      { timeout: 2000 },
    )

    expect(screen.getByRole('button', { name: 'Restore Wallet' })).toBeEnabled()
  })

  it('calls importWalletAndEncryptSecrets with session app password', async () => {
    vi.useRealTimers()
    const user = userEvent.setup()
    mockValidateMnemonic.mockResolvedValue(true)
    mockImportWalletAndEncryptSecrets.mockResolvedValue({
      encryptedBlob: { ciphertext: new Uint8Array(0), iv: new Uint8Array(12), salt: new Uint8Array(16) },
      walletResult: {
        externalDescriptor: 'ext',
        internalDescriptor: 'int',
        firstAddress: 'tb1test',
        changesetJson: '{}',
      },
    })
    mockFullScanWallet.mockResolvedValue({
      balance: {
        confirmedSats: 0,
        trustedPendingSats: 0,
        untrustedPendingSats: 0,
        immatureSats: 0,
        totalSats: 0,
      },
      changesetJson: '{}',
    })
    mockGetBalance.mockResolvedValue({
      confirmedSats: 0,
      trustedPendingSats: 0,
      untrustedPendingSats: 0,
      immatureSats: 0,
      totalSats: 0,
    })
    mockGetTransactionList.mockResolvedValue([])
    renderWithProviders(<ImportWalletPage />)

    await user.type(screen.getByLabelText('Seed Phrase'), TEST_MNEMONIC_12)
    await waitFor(
      () => expect(screen.getByText('Valid mnemonic')).toBeInTheDocument(),
      { timeout: 2000 },
    )

    await user.click(screen.getByRole('button', { name: 'Restore Wallet' }))

    await waitFor(() => {
      expect(mockImportWalletAndEncryptSecrets).toHaveBeenCalledWith({
        mnemonic: TEST_MNEMONIC_12,
        network: 'signet',
        addressType: 'taproot',
        accountId: 0,
      })
    })
    expect(mockEnsureWalletSecretsSession).toHaveBeenCalledWith(undefined)
  })

  it('shows an error toast and does not encrypt when the seed is already used', async () => {
    vi.useRealTimers()
    const user = userEvent.setup()
    mockValidateMnemonic.mockResolvedValue(true)
    mockFindWalletWithSameMnemonic.mockResolvedValue({ walletId: 4, name: 'Savings' })
    renderWithProviders(<ImportWalletPage />)

    await user.type(screen.getByLabelText('Seed Phrase'), TEST_MNEMONIC_12)
    await waitFor(
      () => expect(screen.getByText('Valid mnemonic')).toBeInTheDocument(),
      { timeout: 2000 },
    )

    await user.click(screen.getByRole('button', { name: 'Restore Wallet' }))

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        'This seed phrase is already used by “Savings”.',
      )
    })
    expect(mockImportWalletAndEncryptSecrets).not.toHaveBeenCalled()
    expect(mockMutateAsync).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Seed Phrase')).toHaveValue(TEST_MNEMONIC_12)
    const sessionCallOrder = mockEnsureWalletSecretsSession.mock.invocationCallOrder[0]
    const duplicateCheckCallOrder = mockFindWalletWithSameMnemonic.mock.invocationCallOrder[0]
    expect(sessionCallOrder).toBeLessThan(duplicateCheckCallOrder)
  })

  it('shows a banner naming the damaged wallet with delete-and-reimport guidance', async () => {
    vi.useRealTimers()
    const user = userEvent.setup()
    mockValidateMnemonic.mockResolvedValue(true)
    mockFindWalletWithSameMnemonic.mockRejectedValue(
      new StoredMnemonicUndecryptableError(4, 'Savings'),
    )
    renderWithProviders(<ImportWalletPage />)

    await user.type(screen.getByLabelText('Seed Phrase'), TEST_MNEMONIC_12)
    await waitFor(
      () => expect(screen.getByText('Valid mnemonic')).toBeInTheDocument(),
      { timeout: 2000 },
    )

    await user.click(screen.getByRole('button', { name: 'Restore Wallet' }))

    const banner = await screen.findByRole('alert')
    expect(banner).toHaveTextContent('“Savings”')
    expect(banner).toHaveTextContent(/delete/i)
    expect(banner).toHaveTextContent(/import it again/i)
    expect(banner).toHaveTextContent(/without/i)
    expect(within(banner).getByRole('link', { name: 'Open Wallets' })).toHaveAttribute(
      'href',
      '/wallet/wallets',
    )
    expect(toast.error).not.toHaveBeenCalled()
    expect(mockImportWalletAndEncryptSecrets).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Seed Phrase')).toHaveValue(TEST_MNEMONIC_12)
  })

  it('identifies the damaged wallet by id when its name cannot be read', async () => {
    vi.useRealTimers()
    const user = userEvent.setup()
    mockValidateMnemonic.mockResolvedValue(true)
    mockFindWalletWithSameMnemonic.mockRejectedValue(
      new StoredMnemonicUndecryptableError(4, null),
    )
    renderWithProviders(<ImportWalletPage />)

    await user.type(screen.getByLabelText('Seed Phrase'), TEST_MNEMONIC_12)
    await waitFor(
      () => expect(screen.getByText('Valid mnemonic')).toBeInTheDocument(),
      { timeout: 2000 },
    )

    await user.click(screen.getByRole('button', { name: 'Restore Wallet' }))

    const banner = await screen.findByRole('alert')
    expect(banner).toHaveTextContent('wallet 4')
    expect(banner).toHaveTextContent(/name could not be read/i)
    expect(toast.error).not.toHaveBeenCalled()
    expect(mockImportWalletAndEncryptSecrets).not.toHaveBeenCalled()
  })

  it('opens password modal when secrets session is inactive', async () => {
    vi.useRealTimers()
    const user = userEvent.setup()
    mockIsWalletSecretsSessionActive.mockResolvedValue(false)
    mockValidateMnemonic.mockResolvedValue(true)
    mockImportWalletAndEncryptSecrets.mockResolvedValue({
      encryptedPayload: { ciphertext: new Uint8Array(0), iv: new Uint8Array(12), salt: new Uint8Array(16) },
      encryptedMnemonic: { ciphertext: new Uint8Array(0), iv: new Uint8Array(12), salt: new Uint8Array(16) },
      walletResult: {
        externalDescriptor: 'ext',
        internalDescriptor: 'int',
        firstAddress: 'tb1test',
        changesetJson: '{}',
      },
    })
    renderWithProviders(<ImportWalletPage />)

    await user.type(screen.getByLabelText('Seed Phrase'), TEST_MNEMONIC_12)
    await waitFor(
      () => expect(screen.getByText('Valid mnemonic')).toBeInTheDocument(),
      { timeout: 2000 },
    )

    await user.click(screen.getByRole('button', { name: 'Restore Wallet' }))

    expect(screen.getByRole('heading', { name: 'Enter app password' })).toBeInTheDocument()
    await user.type(screen.getByLabelText('Bitcoin Codex app password'), 'validpassword123')
    await user.click(screen.getByRole('button', { name: 'Restore wallet' }))

    await waitFor(() => {
      expect(mockEnsureWalletSecretsSession).toHaveBeenCalledWith('validpassword123')
    })
  })

  it('shows loading spinner during restore', async () => {
    vi.useRealTimers()
    const user = userEvent.setup()
    mockValidateMnemonic.mockResolvedValue(true)
    let resolveImport: (value: unknown) => void
    mockImportWalletAndEncryptSecrets.mockReturnValue(
      new Promise((resolve) => {
        resolveImport = resolve
      }),
    )
    renderWithProviders(<ImportWalletPage />)

    await user.type(screen.getByLabelText('Seed Phrase'), TEST_MNEMONIC_12)
    await waitFor(
      () => expect(screen.getByText('Valid mnemonic')).toBeInTheDocument(),
      { timeout: 2000 },
    )

    await user.click(screen.getByRole('button', { name: 'Restore Wallet' }))

    await waitFor(() => {
      expect(screen.getByText('Restoring wallet...')).toBeInTheDocument()
    })

    resolveImport!({
      encryptedBlob: { ciphertext: new Uint8Array(0), iv: new Uint8Array(12), salt: new Uint8Array(16) },
      walletResult: {
        externalDescriptor: 'ext',
        internalDescriptor: 'int',
        firstAddress: 'tb1test',
        changesetJson: '{}',
      },
    })
  })
})
