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
import { StartRoute } from '@/pages/start/StartRoute'
import { usePostLockPrivacyRedirectStore } from '@/stores/postLockPrivacyRedirectStore'

const completionState = vi.hoisted(() => ({
  completedAt: null as string | null,
  isPending: false,
}))

vi.mock('@/db', () => ({
  useWallets: () => ({ data: [] as { walletId: number }[] }),
  useWallet: () => ({ data: null, isSuccess: false }),
  useGuideCompletedAt: () => ({
    data: completionState.isPending ? undefined : completionState.completedAt,
    isPending: completionState.isPending,
  }),
}))

vi.mock('@/db/storage-adapter', () => ({
  sqliteStorage: {
    getItem: async () => null,
    setItem: async () => undefined,
    removeItem: async () => undefined,
  },
}))

function renderStartRoute() {
  const rootRoute = createRootRoute({
    component: () => (
      <InfomodeProvider>
        <Outlet />
      </InfomodeProvider>
    ),
  })
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    component: StartRoute,
  })
  const introductionRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/guides/introduction',
    component: () => <div>Introduction</div>,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([indexRoute, introductionRoute]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  return render(<RouterProvider router={router} />)
}

describe('StartRoute', () => {
  beforeEach(() => {
    completionState.completedAt = null
    completionState.isPending = false
    usePostLockPrivacyRedirectStore.getState().dismissPrivacyRedirectBanner()
  })

  it('opens the introduction when it is not complete', async () => {
    renderStartRoute()

    expect(await screen.findByText('Introduction')).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'App areas' })).not.toBeInTheDocument()
  })

  it('shows the start page when the introduction is complete', async () => {
    completionState.completedAt = '2026-01-01T00:00:00.000Z'
    renderStartRoute()

    expect(await screen.findByRole('navigation', { name: 'App areas' })).toBeInTheDocument()
    expect(screen.queryByText('Introduction')).not.toBeInTheDocument()
  })
})
