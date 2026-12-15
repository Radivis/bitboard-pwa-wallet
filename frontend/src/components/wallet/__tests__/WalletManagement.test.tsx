import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router'
import { InfomodeProvider } from '@/components/infomode/InfomodeProvider'
import { WalletManagement } from '@/components/wallet/WalletManagement'
import { useWalletDeletionStore } from '@/stores/walletDeletionStore'
import { useWalletStore } from '@/stores/walletStore'

vi.mock('@/db/hooks', () => ({
  useWallets: () => ({ data: [{ walletId: 1, name: 'Main' }] }),
  useWallet: () => ({ data: { name: 'Main' }, isSuccess: true }),
  useUpdateWallet: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeleteWallet: () => ({ mutateAsync: vi.fn(), isPending: false }),
  deleteActiveWalletRecord: vi.fn(),
  useWalletNoMnemonicBackupFlag: () => ({ data: false }),
}))

vi.mock('@/db/storage-adapter', () => ({
  sqliteStorage: {
    getItem: async () => null,
    setItem: async () => undefined,
    removeItem: async () => undefined,
  },
}))

function renderWalletManagement() {
  const rootRoute = createRootRoute({
    component: () => (
      <InfomodeProvider>
        <Outlet />
      </InfomodeProvider>
    ),
  })
  const managementRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: 'wallet/management',
    component: WalletManagement,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([managementRoute]),
    history: createMemoryHistory({ initialEntries: ['/wallet/management'] }),
  })
  return render(<RouterProvider router={router} />)
}

describe('WalletManagement', () => {
  beforeEach(() => {
    useWalletStore.setState({ activeWalletId: 1, walletStatus: 'unlocked' })
    useWalletDeletionStore.setState({ phase: 'idle', deletingWalletId: null })
  })

  it('renders the wallet actions', async () => {
    renderWalletManagement()

    expect(await screen.findByRole('button', { name: 'Save name' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add Wallet' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Delete wallet' })).toBeInTheDocument()
  })

  it('shows the deleting spinner from the store after the page is mounted again', async () => {
    useWalletDeletionStore.setState({ phase: 'deleting', deletingWalletId: 1 })
    renderWalletManagement()

    const deleteButton = await screen.findByRole('button', { name: 'Deleting…' })
    expect(deleteButton).toBeDisabled()
    expect(deleteButton).toHaveAttribute('aria-busy', 'true')
    expect(deleteButton.querySelector('.animate-spin')).not.toBeNull()
  })

  it('keeps the next wallet’s delete button idle while another wallet is still being removed', async () => {
    useWalletStore.setState({ activeWalletId: 2, walletStatus: 'unlocked' })
    useWalletDeletionStore.setState({ phase: 'deleting', deletingWalletId: 1 })
    renderWalletManagement()

    const deleteButton = await screen.findByRole('button', { name: 'Delete wallet' })
    expect(deleteButton).toBeEnabled()
    expect(deleteButton).not.toHaveAttribute('aria-busy', 'true')
  })
})
