import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Link,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router'
import { WalletTopBar, type WalletTopBarProps } from '@/components/WalletTopBar'
import { DESIGN_WALLET_DRAWER_ID } from '@/components/design/DesignWalletDrawer'
import { InfomodeProvider } from '@/components/infomode/InfomodeProvider'
import { createTestQueryClient } from '@/test-utils/test-utils'
import { useNearZeroSecurityStore } from '@/stores/nearZeroSecurityStore'
import { usePostLockPrivacyRedirectStore } from '@/stores/postLockPrivacyRedirectStore'
import { useWalletStore } from '@/stores/walletStore'

const dbState = vi.hoisted(() => ({
  wallets: [] as { walletId: number; name: string }[],
  activeWallet: null as { walletId: number; name: string } | null,
}))

const orchestrateLockMock = vi.hoisted(() => vi.fn())
const unreadCountState = vi.hoisted(() => ({ count: 0 }))

vi.mock('@/db/hooks', () => ({
  useWallets: () => ({ data: dbState.wallets }),
  useWallet: () => ({
    data: dbState.activeWallet,
    isSuccess: dbState.activeWallet != null,
  }),
}))

vi.mock('@/lib/wallet/lifecycle/lock-lifecycle-orchestrator', () => ({
  orchestrateLock: orchestrateLockMock,
}))

vi.mock('@/db/database', () => ({
  ensureSchemaAndDataMigrated: async () => undefined,
  getDatabase: () => ({}),
}))

vi.mock('@/db/inbox-notes', () => ({
  countUnreadInboxNotes: async () => unreadCountState.count,
}))

vi.mock('@/components/WalletUnlock', () => ({
  WalletUnlock: ({ onUnlockSuccess }: { onUnlockSuccess?: () => void }) => (
    <div role="dialog" aria-label="Unlock Wallet">
      <button type="button" onClick={() => onUnlockSuccess?.()}>
        Complete unlock
      </button>
    </div>
  ),
}))

vi.mock('@/db/storage-adapter', () => ({
  sqliteStorage: {
    getItem: async () => null,
    setItem: async () => undefined,
    removeItem: async () => undefined,
  },
}))

function TopBarHarness() {
  const [sideDrawerOpen, setSideDrawerOpen] = useState(false)
  const [networkDrawerOpen, setNetworkDrawerOpen] = useState(false)
  const [walletDrawerOpen, setWalletDrawerOpen] = useState(false)
  const barProps: WalletTopBarProps = {
    sideDrawerOpen,
    networkDrawerOpen,
    walletDrawerOpen,
    onToggleSideDrawer: () => {
      setNetworkDrawerOpen(false)
      setWalletDrawerOpen(false)
      setSideDrawerOpen((open) => !open)
    },
    onToggleNetworkDrawer: () => {
      setSideDrawerOpen(false)
      setWalletDrawerOpen(false)
      setNetworkDrawerOpen((open) => !open)
    },
    onToggleWalletDrawer: () => {
      setSideDrawerOpen(false)
      setNetworkDrawerOpen(false)
      setWalletDrawerOpen((open) => !open)
    },
  }
  return (
    <>
      <WalletTopBar {...barProps} />
      <Outlet />
    </>
  )
}

async function renderTopBar(initialPath = '/library') {
  const queryClient = createTestQueryClient()
  const rootRoute = createRootRoute({
    component: () => (
      <QueryClientProvider client={queryClient}>
        <InfomodeProvider>
          <TopBarHarness />
        </InfomodeProvider>
      </QueryClientProvider>
    ),
  })
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    component: () => <div>Start page</div>,
  })
  const libraryRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: 'library',
    component: () => <Link to="/settings">Open settings</Link>,
  })
  const settingsRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: 'settings',
    component: () => <div>Settings page</div>,
  })
  const receiveRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: 'wallet/receive',
    component: () => <div>Receive page</div>,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([indexRoute, libraryRoute, settingsRoute, receiveRoute]),
    history: createMemoryHistory({ initialEntries: [initialPath] }),
  })
  const view = render(<RouterProvider router={router} />)
  await screen.findByRole('link', { name: 'Home' })
  return view
}

describe('WalletTopBar', () => {
  beforeEach(() => {
    dbState.wallets = []
    dbState.activeWallet = null
    orchestrateLockMock.mockReset()
    orchestrateLockMock.mockResolvedValue(undefined)
    useWalletStore.setState({
      walletStatus: 'none',
      activeWalletId: null,
      networkMode: 'testnet',
      loadedDescriptorWallet: null,
    })
    usePostLockPrivacyRedirectStore.getState().dismissPrivacyRedirectBanner()
    useNearZeroSecurityStore.setState({ active: false })
    document.title = ''
    unreadCountState.count = 0
  })

  afterEach(() => {
    document.title = ''
  })

  it('hides back on the first history entry and goes back after a later page', async () => {
    const user = userEvent.setup()
    await renderTopBar()

    expect(screen.queryByRole('button', { name: 'Back' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Home' }).tagName).toBe('A')

    await user.click(screen.getByRole('link', { name: 'Open settings' }))
    expect(await screen.findByText('Settings page')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Back' }))

    expect(await screen.findByRole('link', { name: 'Open settings' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Back' })).not.toBeInTheDocument()
  })

  it('opens Start when the home logo is clicked', async () => {
    const user = userEvent.setup()
    await renderTopBar()

    await user.click(screen.getByRole('link', { name: 'Home' }))

    expect(await screen.findByText('Start page')).toBeInTheDocument()
  })

  it('shows the network badge only while the wallet is unlocked', async () => {
    useWalletStore.setState({ walletStatus: 'locked', activeWalletId: 1 })
    const { unmount } = await renderTopBar()

    expect(screen.queryByRole('button', { name: 'Network, Testnet 4' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Unlock wallet' })).toBeInTheDocument()
    unmount()

    useWalletStore.setState({ walletStatus: 'unlocked', activeWalletId: 1 })
    await renderTopBar()

    expect(screen.getByRole('button', { name: 'Network, Testnet 4' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Lock Wallet' })).toBeInTheDocument()
  })

  it('hides wallet drawer trigger and name while locked', async () => {
    dbState.wallets = [
      { walletId: 1, name: 'Alpha' },
      { walletId: 2, name: 'Beta' },
    ]
    dbState.activeWallet = { walletId: 1, name: 'Alpha' }
    useWalletStore.setState({ walletStatus: 'locked', activeWalletId: 1 })
    await renderTopBar()

    expect(screen.getByRole('button', { name: 'Unlock wallet' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Wallets' })).not.toBeInTheDocument()
    expect(screen.queryByText('Alpha')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Network, Testnet 4' })).not.toBeInTheDocument()
  })

  it('shows the wallet icon and medium-screen name only when there is more than one wallet', async () => {
    dbState.wallets = [{ walletId: 1, name: 'Alpha' }]
    dbState.activeWallet = { walletId: 1, name: 'Alpha' }
    useWalletStore.setState({ walletStatus: 'unlocked', activeWalletId: 1 })
    const { unmount } = await renderTopBar()

    expect(screen.queryByRole('button', { name: 'Wallets' })).not.toBeInTheDocument()
    expect(screen.queryByText('Alpha')).not.toBeInTheDocument()
    unmount()

    dbState.wallets = [
      { walletId: 1, name: 'Alpha' },
      { walletId: 2, name: 'Beta' },
    ]
    await renderTopBar()

    const walletName = screen.getByText('Alpha')
    expect(walletName.className).toContain('hidden')
    expect(walletName.className).toContain('md:block')
    expect(walletName.previousElementSibling).toHaveAttribute('aria-label', 'Wallets')
    expect(walletName.nextElementSibling?.querySelector('button')).toHaveAttribute(
      'aria-label',
      'Lock Wallet',
    )
  })

  it('toggles the wallet drawer from the wallet icon', async () => {
    const user = userEvent.setup()
    dbState.wallets = [
      { walletId: 1, name: 'Alpha' },
      { walletId: 2, name: 'Beta' },
    ]
    dbState.activeWallet = { walletId: 1, name: 'Alpha' }
    useWalletStore.setState({ walletStatus: 'unlocked', activeWalletId: 1 })
    await renderTopBar()

    const walletsButton = screen.getByRole('button', { name: 'Wallets' })
    expect(walletsButton).toHaveAttribute('aria-expanded', 'false')
    expect(walletsButton).toHaveAttribute('aria-controls', DESIGN_WALLET_DRAWER_ID)

    await user.click(walletsButton)
    expect(walletsButton).toHaveAttribute('aria-expanded', 'true')

    await user.click(walletsButton)
    expect(walletsButton).toHaveAttribute('aria-expanded', 'false')
  })

  it('locks an unlocked wallet and opens unlock when the wallet is locked', async () => {
    const user = userEvent.setup()
    useWalletStore.setState({ walletStatus: 'unlocked', activeWalletId: 1 })
    const { unmount } = await renderTopBar()

    const lockButton = screen.getByRole('button', { name: 'Lock Wallet' })
    expect(lockButton.querySelector('.lucide-lock-keyhole-open')).toBeInTheDocument()
    await user.click(lockButton)
    expect(orchestrateLockMock).toHaveBeenCalledTimes(1)
    unmount()

    useWalletStore.setState({ walletStatus: 'locked', activeWalletId: 1 })
    await renderTopBar()

    const unlockButton = screen.getByRole('button', { name: 'Unlock wallet' })
    expect(unlockButton.querySelector('.lucide-lock-keyhole')).toBeInTheDocument()
    await user.click(unlockButton)
    expect(screen.getByRole('dialog', { name: 'Unlock Wallet' })).toBeInTheDocument()
    expect(orchestrateLockMock).toHaveBeenCalledTimes(1)
  })

  it('returns to the page left at lock after the header unlock succeeds', async () => {
    const user = userEvent.setup()
    useWalletStore.setState({ walletStatus: 'locked', activeWalletId: 1 })
    usePostLockPrivacyRedirectStore.getState().setPrivacyRedirectFromLock('/wallet/receive')
    await renderTopBar()

    await user.click(screen.getByRole('button', { name: 'Unlock wallet' }))
    await user.click(screen.getByRole('button', { name: 'Complete unlock' }))

    expect(await screen.findByText('Receive page')).toBeInTheDocument()
    expect(usePostLockPrivacyRedirectStore.getState().privacyRedirect).toBeNull()
  })

  it('returns without a password when near-zero mode is active', async () => {
    const user = userEvent.setup()
    useWalletStore.setState({ walletStatus: 'locked', activeWalletId: 1 })
    usePostLockPrivacyRedirectStore.getState().setPrivacyRedirectFromLock('/wallet/receive')
    useNearZeroSecurityStore.setState({ active: true })
    await renderTopBar()

    await user.click(screen.getByRole('button', { name: 'Unlock wallet' }))

    expect(screen.queryByRole('dialog', { name: 'Unlock Wallet' })).not.toBeInTheDocument()
    expect(await screen.findByText('Receive page')).toBeInTheDocument()
  })

  it('hides the lock when there is no wallet', async () => {
    await renderTopBar()

    expect(screen.queryByRole('button', { name: 'Lock Wallet' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Unlock wallet' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Network, Testnet 4' })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Bitcoin Codex', level: 1 })).toBeInTheDocument()
  })

  it('shows the unread count on the menu button and hides a zero count', async () => {
    unreadCountState.count = 3
    const { unmount } = await renderTopBar()
    const three = await screen.findByRole('button', { name: 'Menu, 3 unread' })
    expect(three).toHaveTextContent('3')
    expect(three.querySelector('[data-slot="design-count"]')).toHaveClass('absolute', 'top-0', 'right-0')
    unmount()

    unreadCountState.count = 100
    const { unmount: unmountCapped } = await renderTopBar()
    const capped = await screen.findByRole('button', { name: 'Menu, 100 unread' })
    expect(capped).toHaveTextContent('99+')
    unmountCapped()

    unreadCountState.count = 0
    await renderTopBar()
    expect(screen.getByRole('button', { name: 'Menu' })).toBeInTheDocument()
    expect(document.querySelector('[data-slot="design-count"]')).toBeNull()
  })
})
