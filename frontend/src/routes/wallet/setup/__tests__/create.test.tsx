import { describe, it, expect, vi, beforeEach } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithProviders, TEST_MNEMONIC_12 } from '@/test-utils/test-providers'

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

const mockCreateWalletAndEncryptSecrets = vi.fn()
vi.mock('@/stores/cryptoStore', () => ({
  useCryptoStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({
      createWalletAndEncryptSecrets: mockCreateWalletAndEncryptSecrets,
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

vi.mock('@/stores/sessionStore', () => ({
  startAutoLockTimer: vi.fn(),
}))

const mockEnsureWalletSecretsSession = vi.fn().mockResolvedValue(undefined)
const mockIsWalletSecretsSessionActive = vi.fn().mockResolvedValue(true)
vi.mock('@/lib/wallet/wallet-secrets-session', () => ({
  ensureWalletSecretsSession: (...args: unknown[]) => mockEnsureWalletSecretsSession(...args),
  isWalletSecretsSessionActive: () => mockIsWalletSecretsSessionActive(),
}))

const mockAbandonFirstRunAppPasswordChoiceIfNoWallets = vi.fn().mockResolvedValue(undefined)
vi.mock('@/lib/wallet/abandon-first-run-app-password-choice', () => ({
  abandonFirstRunAppPasswordChoiceIfNoWallets: (...args: unknown[]) =>
    mockAbandonFirstRunAppPasswordChoiceIfNoWallets(...args),
}))

const dbMocks = vi.hoisted(() => ({
  mockMutateAsync: vi.fn().mockResolvedValue(1),
  mockPersistNewWalletWithSecrets: vi.fn().mockResolvedValue(1),
  mockSetWalletNoMnemonicBackupFlag: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/db/database', () => ({
  getDatabase: vi.fn(),
  ensureSchemaAndDataMigrated: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/db/hooks', () => ({
  useAddWallet: () => ({ mutateAsync: dbMocks.mockMutateAsync }),
  useWallets: () => ({ data: [], isLoading: false }),
}))

vi.mock('@/db/query-keys', () => ({
  walletKeys: {
    all: ['wallet_db', 'wallets'] as const,
    noMnemonicBackup: (id: number) =>
      ['wallet_db', 'wallets', 'no_mnemonic_backup', id] as const,
  },
}))

vi.mock('@/db/wallet-no-mnemonic-backup', () => ({
  setWalletNoMnemonicBackupFlag: dbMocks.mockSetWalletNoMnemonicBackupFlag,
}))

vi.mock('@/db/wallet-persistence', () => ({
  persistNewWalletWithSecrets: dbMocks.mockPersistNewWalletWithSecrets,
}))

vi.mock('@/workers/secrets-channel', () => ({
  ensureSecretsChannel: vi.fn().mockResolvedValue(undefined),
  resetArkadeWorkerSecretsChannel: vi.fn(),
  resetBarkWorkerSecretsChannel: vi.fn(),
}))

vi.mock('@/lib/wallet/bitcoin-utils', () => ({
  toBitcoinNetwork: (mode: string) => mode,
}))

vi.mock('@/lib/wallet/wallet-query-cache-sync', () => ({
  invalidateWalletRelatedQueriesAndNotifyOtherTabs: vi.fn(),
}))

const mockOrchestrateOnchainSetupAfterPersist = vi.fn().mockResolvedValue(undefined)
vi.mock('@/lib/wallet/lifecycle/onchain-setup-lifecycle', () => ({
  orchestrateOnchainSetupAfterPersist: (...args: unknown[]) =>
    mockOrchestrateOnchainSetupAfterPersist(...args),
}))

const BACKUP_RISK_TITLE =
  'Write down these words in order. You will need them to recover your wallet.'
const SKIP_BACKUP_LATER_LABEL = 'Skip \u2013 let\'s do that later'

async function clickNextStep(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Next step' }))
}

async function generateAndShowWords(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Generate and show words' }))
}

async function confirmBackupWritten(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: "I've Written It Down" }))
}

function mockEncryptedBlob() {
  return {
    ciphertext: new Uint8Array(0),
    iv: new Uint8Array(12),
    salt: new Uint8Array(16),
    kdfPhc: '$argon2id$v=19$m=65536,t=2,p=1',
  }
}

function createWalletCryptoResult(overrides: {
  mnemonicForBackup?: string
  wordCount?: number
} = {}) {
  const blob = mockEncryptedBlob()
  return {
    encryptedPayload: blob,
    encryptedMnemonic: blob,
    walletResult: { firstAddress: 'addr' },
    mnemonicForBackup: overrides.mnemonicForBackup ?? TEST_MNEMONIC_12,
    ...overrides,
  }
}

import { CreateWalletPage } from '@/pages/setup/CreateWalletPage'

describe('CreateWalletPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockEnsureWalletSecretsSession.mockResolvedValue(undefined)
    mockIsWalletSecretsSessionActive.mockResolvedValue(true)
    mockAbandonFirstRunAppPasswordChoiceIfNoWallets.mockResolvedValue(undefined)
    dbMocks.mockMutateAsync.mockResolvedValue(1)
    dbMocks.mockPersistNewWalletWithSecrets.mockResolvedValue(1)
    dbMocks.mockSetWalletNoMnemonicBackupFlag.mockResolvedValue(undefined)
  })

  it('renders step 1 with 12 words selected by default', () => {
    renderWithProviders(<CreateWalletPage />)
    expect(screen.getByText('Step 1/3')).toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: 'Step 1 of 3' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Create Wallet' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '12 Words' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: '24 Words' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument()
  })

  it('clicking 24 Words then Generate and show words calls createWalletAndEncryptSecrets with 24', async () => {
    const user = userEvent.setup()
    mockCreateWalletAndEncryptSecrets.mockResolvedValueOnce(
      createWalletCryptoResult({
        mnemonicForBackup: 'a '.repeat(24).trim(),
      }),
    )
    renderWithProviders(<CreateWalletPage />)

    await user.click(screen.getByText('24 Words'))
    await generateAndShowWords(user)
    expect(mockEnsureWalletSecretsSession).toHaveBeenCalledWith(undefined)
    expect(mockCreateWalletAndEncryptSecrets).toHaveBeenCalledWith({
      network: 'signet',
      addressType: 'taproot',
      accountId: 0,
      wordCount: 24,
    })
  })

  it('clicking Next step starts secrets session and creates wallet', async () => {
    const user = userEvent.setup()
    mockCreateWalletAndEncryptSecrets.mockResolvedValueOnce(createWalletCryptoResult())
    renderWithProviders(<CreateWalletPage />)

    await clickNextStep(user)
    expect(mockEnsureWalletSecretsSession).toHaveBeenCalledWith(undefined)
    expect(mockCreateWalletAndEncryptSecrets).toHaveBeenCalledWith({
      network: 'signet',
      addressType: 'taproot',
      accountId: 0,
      wordCount: 12,
    })
  })

  it('advances to step 2 on successful create', async () => {
    const user = userEvent.setup()
    mockCreateWalletAndEncryptSecrets.mockResolvedValueOnce(createWalletCryptoResult())
    renderWithProviders(<CreateWalletPage />)

    await clickNextStep(user)

    await waitFor(() => {
      expect(screen.getByText('Step 2/3')).toBeInTheDocument()
    })
    expect(screen.getByText('Backup Seed Phrase')).toBeInTheDocument()
    expect(screen.getAllByText(/^\d+ \S+$/)).toHaveLength(12)
  })

  it('step 2 displays mnemonic words in grid', async () => {
    const user = userEvent.setup()
    mockCreateWalletAndEncryptSecrets.mockResolvedValueOnce(createWalletCryptoResult())
    renderWithProviders(<CreateWalletPage />)

    await clickNextStep(user)
    const seedWords = TEST_MNEMONIC_12.split(' ')
    await waitFor(() => {
      expect(screen.getByText(`1 ${seedWords[0]}`)).toBeInTheDocument()
      expect(screen.getByText(`12 ${seedWords[11]}`)).toBeInTheDocument()
    })
  })

  it('step 2 shows warning text', async () => {
    const user = userEvent.setup()
    mockCreateWalletAndEncryptSecrets.mockResolvedValueOnce(createWalletCryptoResult())
    renderWithProviders(<CreateWalletPage />)

    await clickNextStep(user)
    await waitFor(() => {
      expect(screen.getByText(BACKUP_RISK_TITLE).closest('[data-slot="design-banner"]')).toHaveAttribute(
        'data-status',
        'risk',
      )
    })
  })

  it('step 2 Next step advances to step 3', async () => {
    const user = userEvent.setup()
    mockCreateWalletAndEncryptSecrets.mockResolvedValueOnce(createWalletCryptoResult())
    renderWithProviders(<CreateWalletPage />)

    await clickNextStep(user)
    await waitFor(() => {
      expect(screen.getByRole('button', { name: "I've Written It Down" })).toBeEnabled()
    })
    await clickNextStep(user)
    expect(screen.getByText('Step 3/3')).toBeInTheDocument()
    expect(screen.getByText('Verify Seed Phrase')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Next step' })).not.toBeInTheDocument()
  })

  it('step 3 shows 3 verification input fields', async () => {
    const user = userEvent.setup()
    mockCreateWalletAndEncryptSecrets.mockResolvedValueOnce(createWalletCryptoResult())
    renderWithProviders(<CreateWalletPage />)

    await clickNextStep(user)
    await waitFor(() => screen.getByRole('button', { name: "I've Written It Down" }))
    await confirmBackupWritten(user)

    const inputs = screen.getAllByPlaceholderText(/Enter word #/)
    expect(inputs).toHaveLength(3)
  })

  it('step 3 Confirm & Finish disabled until correct words entered', async () => {
    const user = userEvent.setup()
    mockCreateWalletAndEncryptSecrets.mockResolvedValueOnce(createWalletCryptoResult())
    renderWithProviders(<CreateWalletPage />)

    await clickNextStep(user)
    await waitFor(() => screen.getByRole('button', { name: "I've Written It Down" }))
    await confirmBackupWritten(user)

    const confirmBtn = screen.getByRole('button', { name: 'Confirm & Finish' })
    expect(confirmBtn).toBeDisabled()
  })

  it('step 3 Confirm & Finish enabled when correct words entered', async () => {
    const user = userEvent.setup()
    mockCreateWalletAndEncryptSecrets.mockResolvedValueOnce(createWalletCryptoResult())
    renderWithProviders(<CreateWalletPage />)

    await clickNextStep(user)
    await waitFor(() => screen.getByRole('button', { name: "I've Written It Down" }))
    await confirmBackupWritten(user)

    const words = TEST_MNEMONIC_12.split(' ')
    const inputs = screen.getAllByPlaceholderText(/Enter word #/)
    for (const input of inputs) {
      const placeholder = input.getAttribute('placeholder')!
      const wordNum = parseInt(placeholder.replace('Enter word #', ''))
      await user.type(input, words[wordNum - 1])
    }

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Confirm & Finish' })).toBeEnabled()
    })
  })

  it('step 1 Next step is enabled without typing a password', () => {
    renderWithProviders(<CreateWalletPage />)
    expect(screen.getByRole('button', { name: 'Generate and show words' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Next step' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Last step' })).toBeEnabled()
  })

  it('step indicator shows correct step number', () => {
    renderWithProviders(<CreateWalletPage />)
    expect(screen.getByText('Step 1/3')).toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: 'Step 1 of 3' })).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: 'Guide step navigation' })).toBeInTheDocument()
  })

  it('shows Generate but skip backup button on step 1', () => {
    renderWithProviders(<CreateWalletPage />)
    expect(
      screen.getByRole('button', { name: 'Generate but skip backup' }),
    ).toBeInTheDocument()
  })

  it('opens quick start warning dialog and Abort closes it', async () => {
    const user = userEvent.setup()
    renderWithProviders(<CreateWalletPage />)

    await user.click(screen.getByRole('button', { name: 'Generate but skip backup' }))
    expect(screen.getByRole('heading', { name: 'Quick start without viewing backup' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Abort' }))
    await waitFor(() => {
      expect(
        screen.queryByRole('heading', { name: 'Quick start without viewing backup' }),
      ).not.toBeInTheDocument()
    })
    expect(mockCreateWalletAndEncryptSecrets).not.toHaveBeenCalled()
  })

  it('Understood! Proceed! creates wallet with no-mnemonic-backup flag and navigates', async () => {
    const user = userEvent.setup()
    mockCreateWalletAndEncryptSecrets.mockResolvedValueOnce(createWalletCryptoResult())
    dbMocks.mockPersistNewWalletWithSecrets.mockImplementation(
      async (params: { insertWalletRow: () => Promise<number> }) => {
        await params.insertWalletRow()
        return 1
      },
    )
    renderWithProviders(<CreateWalletPage />)

    await user.click(screen.getByRole('button', { name: 'Generate but skip backup' }))
    await user.click(screen.getByRole('button', { name: 'Understood! Proceed!' }))

    await waitFor(() => {
      expect(dbMocks.mockPersistNewWalletWithSecrets).toHaveBeenCalled()
      expect(mockNavigate).toHaveBeenCalledWith({ to: '/wallet' })
    })
    expect(dbMocks.mockMutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Main Wallet' }),
    )
    expect(dbMocks.mockMutateAsync.mock.calls[0]?.[0]?.name).not.toMatch(/Wallet \d+/)
    expect(mockSetBalance).toHaveBeenCalledWith(null)
    expect(mockSetTransactions).toHaveBeenCalledWith([])
    expect(mockSetLastSyncTime).toHaveBeenCalledWith(null)
    expect(dbMocks.mockSetWalletNoMnemonicBackupFlag).toHaveBeenCalled()
    expect(screen.queryByText('Step 2/3')).not.toBeInTheDocument()
  })

  it('step 2 skip persists markNoMnemonicBackup and finishes setup', async () => {
    const user = userEvent.setup()
    mockCreateWalletAndEncryptSecrets.mockResolvedValueOnce(createWalletCryptoResult())
    dbMocks.mockPersistNewWalletWithSecrets.mockImplementation(
      async (params: { insertWalletRow: () => Promise<number> }) => {
        await params.insertWalletRow()
        return 1
      },
    )
    renderWithProviders(<CreateWalletPage />)

    await clickNextStep(user)
    await waitFor(() => {
      expect(screen.getByRole('button', { name: SKIP_BACKUP_LATER_LABEL })).toBeInTheDocument()
    })
    await user.click(screen.getByRole('button', { name: SKIP_BACKUP_LATER_LABEL }))
    expect(screen.getByRole('heading', { name: 'Quick start without viewing backup' })).toBeInTheDocument()
    expect(screen.getByText(/stores it encrypted on this device/)).toBeInTheDocument()
    expect(screen.getByText(/make a backup of the seed phrase immediately/)).toBeInTheDocument()
    expect(screen.getByText(/treat total loss as the expected outcome/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Abort' }))
    await waitFor(() => {
      expect(
        screen.queryByRole('heading', { name: 'Quick start without viewing backup' }),
      ).not.toBeInTheDocument()
    })
    expect(dbMocks.mockSetWalletNoMnemonicBackupFlag).not.toHaveBeenCalled()
    expect(screen.getByText('Step 2/3')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: SKIP_BACKUP_LATER_LABEL }))
    await user.click(screen.getByRole('button', { name: 'Understood! Proceed!' }))

    await waitFor(() => {
      expect(dbMocks.mockSetWalletNoMnemonicBackupFlag).toHaveBeenCalled()
      expect(mockNavigate).toHaveBeenCalledWith({ to: '/wallet' })
    })
    expect(mockCreateWalletAndEncryptSecrets).toHaveBeenCalledTimes(1)
  })

  it('Last step from the word count does not skip verification', async () => {
    const user = userEvent.setup()
    mockCreateWalletAndEncryptSecrets.mockResolvedValueOnce(createWalletCryptoResult())
    renderWithProviders(<CreateWalletPage />)

    await clickNextStep(user)
    await waitFor(() => {
      expect(screen.getByText('Step 2/3')).toBeInTheDocument()
    })
    await user.click(screen.getByRole('button', { name: 'Previous step' }))
    expect(screen.getByText('Step 1/3')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Generate and show words' }))
    expect(screen.getByText('Step 2/3')).toBeInTheDocument()
    expect(screen.queryByText('Step 3/3')).not.toBeInTheDocument()
    expect(mockCreateWalletAndEncryptSecrets).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('button', { name: 'Previous step' }))
    await user.click(screen.getByRole('button', { name: 'Last step' }))
    expect(screen.getByText('Step 2/3')).toBeInTheDocument()
    expect(screen.queryByText('Step 3/3')).not.toBeInTheDocument()
    expect(mockCreateWalletAndEncryptSecrets).toHaveBeenCalledTimes(1)
  })

  it('back arrow abandons first-run app password choice and returns to setup', async () => {
    const user = userEvent.setup()
    renderWithProviders(<CreateWalletPage />)

    await user.click(screen.getByRole('button', { name: 'Back to setup' }))

    await waitFor(() => {
      expect(mockAbandonFirstRunAppPasswordChoiceIfNoWallets).toHaveBeenCalledTimes(1)
    })
    expect(mockNavigate).toHaveBeenCalledWith({ to: '/wallet/setup' })
  })
})
