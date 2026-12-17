import { describe, it, expect, vi, beforeEach } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithProviders } from '@/test-utils/test-providers'

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    createFileRoute: (_path: string) => (options: Record<string, unknown>) => ({
      options,
    }),
    useNavigate: () => vi.fn(),
    useSearch: () => ({ openDelete: false }),
  }
})

const mockTerminateWorker = vi.fn()
const mockClearSession = vi.fn()
const mockLockWallet = vi.fn()
const cryptoStoreState = {
  terminateWorker: mockTerminateWorker,
  lockAndPurgeSensitiveRuntimeState: async () => {
    mockLockWallet()
    mockTerminateWorker()
    mockClearSession()
  },
}
vi.mock('@/stores/cryptoStore', () => ({
  useCryptoStore: Object.assign(
    (selector: (s: Record<string, unknown>) => unknown) =>
      selector(cryptoStoreState),
    {
      getState: () => cryptoStoreState,
    },
  ),
}))

let walletStoreState: Record<string, unknown> = {}
vi.mock('@/stores/walletStore', () => ({
  useWalletStore: Object.assign(
    (selector: (s: Record<string, unknown>) => unknown) =>
      selector(walletStoreState),
    {
      getState: () => walletStoreState,
    },
  ),
}))

vi.mock('@/stores/sessionStore', () => ({
  clearAutoLockTimer: vi.fn(),
}))

const managementDbMocks = vi.hoisted(() => ({
  noMnemonicBackupFlag: false,
}))

const mockDeleteActiveWallet = vi.hoisted(() =>
  vi.fn().mockResolvedValue(undefined),
)

const sumMainnetOnChainSatsMock = vi.hoisted(() =>
  vi.fn().mockResolvedValue(0),
)

vi.mock('@/lib/esplora/mainnet-onchain-balance-probe', () => ({
  sumMainnetOnChainSatsForWallet: sumMainnetOnChainSatsMock,
}))

vi.mock('@/stores/walletDeletionStore', () => ({
  useWalletDeletionStore: (
    selector: (state: {
      phase: 'idle'
      deletingWalletId: null
      deleteActiveWallet: typeof mockDeleteActiveWallet
    }) => unknown,
  ) =>
    selector({
      phase: 'idle',
      deletingWalletId: null,
      deleteActiveWallet: mockDeleteActiveWallet,
    }),
}))

vi.mock('@/db/database', () => ({
  ensureSchemaAndDataMigrated: vi.fn().mockResolvedValue(undefined),
  getDatabase: vi.fn().mockReturnValue({}),
}))

vi.mock('@/db/hooks', () => ({
  useWallets: () => ({ data: [{ walletId: 1, name: 'Test Wallet', createdAt: '' }] }),
  useWallet: () => ({
    data: { walletId: 1, name: 'Test Wallet', createdAt: '' },
    isSuccess: true,
  }),
  useUpdateWallet: () => ({
    mutateAsync: vi.fn().mockResolvedValue(undefined),
    isPending: false,
  }),
  useWalletNoMnemonicBackupFlag: () => ({
    data: managementDbMocks.noMnemonicBackupFlag,
  }),
}))

vi.mock('@/db/near-zero-security', () => ({
  tryLoadNearZeroSessionIntoMemory: vi.fn().mockResolvedValue(false),
}))

import { ManagementPage } from '@/pages/wallet/ManagementPage'
import {
  resetLockLifecycleStateForTests,
  syncLockLifecycleFromWalletStore,
  syncLockLifecycleWithActiveWallet,
} from '@/lib/wallet/lifecycle/lock-lifecycle-orchestrator'

describe('ManagementPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetLockLifecycleStateForTests()
    managementDbMocks.noMnemonicBackupFlag = false
    mockDeleteActiveWallet.mockResolvedValue(undefined)
    sumMainnetOnChainSatsMock.mockResolvedValue(0)
    walletStoreState = {
      activeWalletId: 1,
      walletStatus: 'unlocked',
    }
    syncLockLifecycleWithActiveWallet(1)
    syncLockLifecycleFromWalletStore()
  })

  it('renders wallet management when a wallet is active', () => {
    renderWithProviders(<ManagementPage />)
    expect(screen.getByRole('heading', { name: 'Management' })).toBeInTheDocument()
    expect(screen.getByText('Wallet Management')).toBeInTheDocument()
  })

  it('shows guidance when no wallet is active', () => {
    walletStoreState.activeWalletId = null
    walletStoreState.walletStatus = 'none'
    syncLockLifecycleWithActiveWallet(null)
    renderWithProviders(<ManagementPage />)
    expect(
      screen.getByText(/Create or import a wallet to manage lock/i),
    ).toBeInTheDocument()
    expect(screen.queryByText('Wallet Management')).not.toBeInTheDocument()
    expect(screen.queryByText('Seed Phrase Backup')).not.toBeInTheDocument()
  })

  it('shows seed phrase backup when a wallet is active', () => {
    renderWithProviders(<ManagementPage />)
    expect(screen.getByText('Seed Phrase Backup')).toBeInTheDocument()
  })

  it('shows stressed backup warning when no mnemonic backup flag is set', () => {
    managementDbMocks.noMnemonicBackupFlag = true
    renderWithProviders(<ManagementPage />)
    expect(
      screen.getByText(/No backup of the seed phrase has been recorded for this wallet/i),
    ).toBeInTheDocument()
  })

  it('show seed phrase opens password dialog', async () => {
    const user = userEvent.setup()
    renderWithProviders(<ManagementPage />)

    await user.click(screen.getByRole('button', { name: 'Show Seed Phrase' }))
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Enter Bitcoin Codex app password' }),
      ).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Confirm' })).toBeInTheDocument()
    })
  })

  it('does not render a lock wallet button', () => {
    renderWithProviders(<ManagementPage />)
    expect(screen.queryByRole('button', { name: 'Lock Wallet' })).not.toBeInTheDocument()
  })

  it('delete wallet with no mainnet balance deletes after first confirmation', async () => {
    const user = userEvent.setup()
    sumMainnetOnChainSatsMock.mockResolvedValue(0)
    renderWithProviders(<ManagementPage />)

    await user.click(screen.getByRole('button', { name: 'Delete wallet' }))
    await user.click(screen.getByRole('button', { name: 'Continue' }))

    await waitFor(() => {
      expect(mockDeleteActiveWallet).toHaveBeenCalled()
    })
  })

  it('delete wallet with mainnet balance and backup flag cleared shows scary second step', async () => {
    const user = userEvent.setup()
    sumMainnetOnChainSatsMock.mockResolvedValue(5000)
    managementDbMocks.noMnemonicBackupFlag = false
    renderWithProviders(<ManagementPage />)

    await user.click(screen.getByRole('button', { name: 'Delete wallet' }))
    await user.click(screen.getByRole('button', { name: 'Continue' }))

    await waitFor(() => {
      expect(screen.getByText(/Mainnet bitcoin may be at risk/i)).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: /I have a backup/i }))

    await waitFor(() => {
      expect(mockDeleteActiveWallet).toHaveBeenCalled()
    })
  })

  it('delete wallet with mainnet balance and no mnemonic backup blocks deletion', async () => {
    const user = userEvent.setup()
    sumMainnetOnChainSatsMock.mockResolvedValue(1000)
    managementDbMocks.noMnemonicBackupFlag = true
    renderWithProviders(<ManagementPage />)

    await user.click(screen.getByRole('button', { name: 'Delete wallet' }))
    await user.click(screen.getByRole('button', { name: 'Continue' }))

    await waitFor(() => {
      expect(screen.getByText(/Cannot delete this wallet/i)).toBeInTheDocument()
    })

    expect(
      screen.getByText(/Deletion cannot proceed while the "no mnemonic backup" flag is set/i),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Understood' }))

    expect(mockDeleteActiveWallet).not.toHaveBeenCalled()
  })
})
