import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router'
import { SqliteStorageUnavailableBanner } from '@/components/SqliteStorageUnavailableBanner'
import { InfomodeProvider } from '@/components/infomode/InfomodeProvider'
import { StartRoute } from '@/pages/start/StartRoute'
import { usePostLockPrivacyRedirectStore } from '@/stores/postLockPrivacyRedirectStore'
import {
  initialSqliteStorageAvailability,
  SqliteStorageAvailabilityEventType,
} from '@/stores/sqliteStorageAvailability'
import { useSqliteStorageAvailabilityStore } from '@/stores/sqliteStorageAvailabilityStore'

const completionState = vi.hoisted(() => ({
  completedAt: null as string | null,
  isPending: false,
  isFetchedAfterMount: true,
  isError: false,
  error: null as Error | null,
}))

vi.mock('@/db/hooks', () => ({
  useWallets: () => ({ data: [] as { walletId: number }[] }),
  useWallet: () => ({ data: null, isSuccess: false }),
  useGuideCompletedAt: () => ({
    data: completionState.isPending ? undefined : completionState.completedAt,
    isPending: completionState.isPending,
    isFetchedAfterMount: completionState.isFetchedAfterMount,
    isError: completionState.isError,
    error: completionState.error,
  }),
}))

const walletDatabaseFileExists = vi.hoisted(() => vi.fn(async () => true))

vi.mock('@/db/opfs/opfs-root-file', async () => {
  const actual = await vi.importActual<typeof import('@/db/opfs/opfs-root-file')>(
    '@/db/opfs/opfs-root-file',
  )
  return {
    ...actual,
    opfsRootFileExists: (...args: unknown[]) => walletDatabaseFileExists(...args),
  }
})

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
        <SqliteStorageUnavailableBanner />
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
    completionState.isFetchedAfterMount = true
    completionState.isError = false
    completionState.error = null
    useSqliteStorageAvailabilityStore.setState({
      availability: initialSqliteStorageAvailability,
    })
    walletDatabaseFileExists.mockReset()
    walletDatabaseFileExists.mockResolvedValue(true)
    usePostLockPrivacyRedirectStore.getState().dismissPrivacyRedirectBanner()
  })

  it('shows a loading spinner while the completion row is being read', async () => {
    completionState.isPending = true
    useSqliteStorageAvailabilityStore.getState().applySqliteStorageAvailabilityEvent({
      type: SqliteStorageAvailabilityEventType.sqliteStorageOpenFailed,
      lastErrorMessage: 'opfs init failed',
      opfsLikelyUnsupported: false,
    })
    renderStartRoute()

    expect(await screen.findByText('Loading...')).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'App areas' })).not.toBeInTheDocument()
    expect(screen.queryByText('Introduction')).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows the startup failure again after leaving / while the completion read is pending', async () => {
    completionState.isPending = true
    useSqliteStorageAvailabilityStore.getState().applySqliteStorageAvailabilityEvent({
      type: SqliteStorageAvailabilityEventType.sqliteStorageOpenFailed,
      lastErrorMessage: 'opfs init failed',
      opfsLikelyUnsupported: false,
    })
    const startRoute = renderStartRoute()
    expect(await screen.findByText('Loading...')).toBeInTheDocument()

    startRoute.unmount()
    render(<SqliteStorageUnavailableBanner />)

    expect(screen.getByRole('alert')).toHaveTextContent('App database could not be opened')
  })

  it('keeps the loading spinner until a failed read has been classified', async () => {
    let resolveWalletDatabaseFileExists: (walletDatabaseFileExists: boolean) => void = () => {}
    walletDatabaseFileExists.mockReturnValue(
      new Promise((resolve) => {
        resolveWalletDatabaseFileExists = resolve
      }),
    )
    completionState.isError = true
    completionState.error = new Error('sqlite failure')
    renderStartRoute()

    expect(await screen.findByText('Loading...')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByText('Introduction')).not.toBeInTheDocument()

    await act(async () => {
      resolveWalletDatabaseFileExists(true)
    })

    expect(await screen.findByText('Introduction')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('Unable to read from wallet database in OPFS')
    expect(screen.queryByText('Loading...')).not.toBeInTheDocument()
  })

  it('opens the introduction when it is not complete', async () => {
    renderStartRoute()

    expect(await screen.findByText('Introduction')).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'App areas' })).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('opens the introduction and explains a failed completion read', async () => {
    completionState.isError = true
    completionState.error = new Error('sqlite failure')
    renderStartRoute()

    expect(await screen.findByText('Introduction')).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'App areas' })).not.toBeInTheDocument()
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Unable to read from wallet database in OPFS')
    expect(screen.getByTestId('sqlite-storage-error-detail')).toHaveTextContent('sqlite failure')
  })

  it('keeps the unreadable banner when a cached incomplete read opens the introduction', async () => {
    completionState.isFetchedAfterMount = false
    useSqliteStorageAvailabilityStore.getState().applySqliteStorageAvailabilityEvent({
      type: SqliteStorageAvailabilityEventType.accessFailureClassifiedAsUnreadable,
      lastErrorMessage: 'sqlite failure',
    })
    renderStartRoute()

    expect(await screen.findByText('Introduction')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('Unable to read from wallet database in OPFS')
    expect(screen.queryByRole('navigation', { name: 'App areas' })).not.toBeInTheDocument()
  })

  it('shows the start page when the introduction is complete', async () => {
    completionState.completedAt = '2026-01-01T00:00:00.000Z'
    completionState.isFetchedAfterMount = true
    useSqliteStorageAvailabilityStore.getState().applySqliteStorageAvailabilityEvent({
      type: SqliteStorageAvailabilityEventType.accessFailureClassifiedAsUnreadable,
      lastErrorMessage: 'stale failure',
    })
    renderStartRoute()

    expect(await screen.findByRole('navigation', { name: 'App areas' })).toBeInTheDocument()
    expect(screen.queryByText('Introduction')).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
