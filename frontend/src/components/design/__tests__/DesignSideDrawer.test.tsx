import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { BookOpen, FlaskConical, Inbox, Settings, Wallet } from 'lucide-react'
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router'
import {
  DesignSideDrawer,
  DESIGN_SIDE_DRAWER_ID,
  type DesignDrawerNavItem,
} from '@/components/design/DesignSideDrawer'
import {
  DRAWER_ENTER_FROM_RIGHT_CLASS,
  DRAWER_EXIT_TO_RIGHT_CLASS,
} from '@/components/design/use-drawer-presence'

vi.mock('@/db/storage-adapter', () => ({
  sqliteStorage: {
    getItem: async () => null,
    setItem: async () => undefined,
    removeItem: async () => undefined,
  },
}))

const drawerNavItems: DesignDrawerNavItem[] = [
  { to: '/wallet', label: 'Wallet', icon: Wallet, selected: true },
  { to: '/lab/blocks', label: 'Lab', icon: FlaskConical, selected: false, linkPreload: false },
  { to: '/library', label: 'Library', icon: BookOpen, selected: false },
  { to: '/settings', label: 'Settings', icon: Settings, selected: false },
]

function renderDrawer(
  props: {
    open?: boolean
    onOpen?: () => void
    onClose?: () => void
    navItems?: DesignDrawerNavItem[]
  } = {},
) {
  const open = props.open ?? true
  const onOpen = props.onOpen ?? vi.fn()
  const onClose = props.onClose ?? vi.fn()
  const navItems = props.navItems ?? drawerNavItems

  function DrawerRoute() {
    return (
      <DesignSideDrawer open={open} onOpen={onOpen} onClose={onClose} navItems={navItems} />
    )
  }

  const rootRoute = createRootRoute({
    component: () => <Outlet />,
  })
  const routes = ['wallet', 'lab/blocks', 'library', 'settings', 'inbox'].map((path) =>
    createRoute({
      getParentRoute: () => rootRoute,
      path,
      component: DrawerRoute,
    }),
  )
  const router = createRouter({
    routeTree: rootRoute.addChildren(routes),
    history: createMemoryHistory({ initialEntries: ['/wallet'] }),
  })

  return {
    onClose,
    onOpen,
    ...render(<RouterProvider router={router} />),
  }
}

describe('DesignSideDrawer', () => {
  it('shows section links and marks the active section selected', async () => {
    renderDrawer()

    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Wallet' })).toBeInTheDocument()
    })
    const walletLink = screen.getByRole('link', { name: 'Wallet' })
    expect(walletLink.className).toContain('--design-nav-background-selected')
    expect(walletLink).toHaveAttribute('aria-current', 'page')
    expect(walletLink).toHaveAttribute('href', '/wallet')
    expect(screen.getByRole('link', { name: 'Lab' })).toHaveAttribute('data-status', 'default')
    expect(screen.getByRole('link', { name: 'Lab' })).toHaveAttribute('href', '/lab/blocks')
    expect(screen.getByRole('link', { name: 'Library' })).toHaveAttribute('href', '/library')
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings')
    expect(screen.getByText('Navigation')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Light mode' })).toBeInTheDocument()
  })

  it('shows the unread count on the inbox row and hides it at zero', async () => {
    const inboxItem = {
      to: '/inbox',
      label: 'Inbox',
      icon: Inbox,
      selected: false,
    }
    const { unmount } = renderDrawer({
      navItems: [...drawerNavItems, { ...inboxItem, unreadCount: 3 }],
    })
    const three = await screen.findByRole('link', { name: 'Inbox, 3 unread' })
    expect(three).toHaveTextContent('3')
    expect(three.querySelector('[data-slot="design-count"]')).toBeInTheDocument()
    unmount()

    const { unmount: unmountCapped } = renderDrawer({
      navItems: [...drawerNavItems, { ...inboxItem, unreadCount: 100 }],
    })
    const capped = await screen.findByRole('link', { name: 'Inbox, 100 unread' })
    expect(capped).toHaveTextContent('99+')
    unmountCapped()

    renderDrawer({
      navItems: [...drawerNavItems, { ...inboxItem, unreadCount: 0 }],
    })
    const inboxLink = await screen.findByRole('link', { name: 'Inbox' })
    expect(inboxLink.querySelector('[data-slot="design-count"]')).toBeNull()
  })

  it('renders a disabled inbox row as a button', async () => {
    renderDrawer({
      navItems: [
        ...drawerNavItems,
        { to: '/inbox', label: 'Inbox', icon: Inbox, selected: false, disabled: true, unreadCount: 4 },
      ],
    })

    const inboxButton = await screen.findByRole('button', { name: 'Inbox' })
    expect(inboxButton).toBeDisabled()
    expect(inboxButton.querySelector('[data-slot="design-count"]')).toBeNull()
    expect(screen.queryByRole('link', { name: 'Inbox' })).not.toBeInTheDocument()
  })

  it('closes when a navigation link is chosen', async () => {
    const user = userEvent.setup()
    const { onClose } = renderDrawer()

    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Settings' })).toBeInTheDocument()
    })
    await user.click(screen.getByRole('link', { name: 'Settings' }))

    expect(onClose).toHaveBeenCalled()
  })

  it('closes on Escape and on the backdrop', async () => {
    const user = userEvent.setup()
    const { onClose } = renderDrawer()

    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: 'Menu' })).toBeInTheDocument()
    })
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)

    await user.click(screen.getByTestId('design-side-drawer-backdrop'))
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('enters from the right and retracts off to the right', async () => {
    const user = userEvent.setup()
    function ClosingDrawer() {
      const [open, setOpen] = useState(true)
      return (
        <>
          <button type="button" onClick={() => setOpen(false)}>
            Close drawer
          </button>
          <DesignSideDrawer
            open={open}
            onOpen={() => setOpen(true)}
            onClose={() => setOpen(false)}
            navItems={drawerNavItems}
          />
        </>
      )
    }

    const rootRoute = createRootRoute({ component: () => <Outlet /> })
    const walletRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: 'wallet',
      component: ClosingDrawer,
    })
    const router = createRouter({
      routeTree: rootRoute.addChildren([walletRoute]),
      history: createMemoryHistory({ initialEntries: ['/wallet'] }),
    })
    render(<RouterProvider router={router} />)

    const panel = await screen.findByRole('dialog', { name: 'Menu' })
    expect(panel).toHaveAttribute('data-motion', 'enter')
    expect(panel).toHaveClass(DRAWER_ENTER_FROM_RIGHT_CLASS)
    expect(panel).toHaveClass('right-0')
    expect(panel).toHaveClass('rounded-bl-[32px]')
    expect(panel.style.left).toBe('')
    expect(screen.getByTestId('design-side-drawer-backdrop')).toHaveAttribute('data-motion', 'enter')
    await waitFor(() => {
      expect(screen.getByTestId('design-side-drawer-backdrop')).toHaveAttribute('data-revealed', '')
    })

    await user.click(screen.getByRole('button', { name: 'Close drawer' }))

    const exitingPanel = document.getElementById(DESIGN_SIDE_DRAWER_ID)
    expect(exitingPanel).toHaveAttribute('data-motion', 'exit')
    expect(exitingPanel).toHaveClass(DRAWER_EXIT_TO_RIGHT_CLASS)
    expect(screen.getByTestId('design-side-drawer-backdrop')).toHaveAttribute('data-motion', 'exit')
    expect(screen.getByTestId('design-side-drawer-backdrop')).not.toHaveAttribute('data-revealed')
    expect(screen.queryByRole('dialog', { name: 'Menu' })).not.toBeInTheDocument()

    await waitFor(() => {
      expect(document.getElementById(DESIGN_SIDE_DRAWER_ID)).toBeNull()
    })
  })
})
