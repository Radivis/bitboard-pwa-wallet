import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router'
import { SqliteStorageUnavailableBanner } from '@/components/SqliteStorageUnavailableBanner'
import {
  initialSqliteStorageAvailability,
  SqliteStorageAvailabilityEventType,
} from '@/stores/sqliteStorageAvailability'
import { useSqliteStorageAvailabilityStore } from '@/stores/sqliteStorageAvailabilityStore'

function renderUnreadableBanner() {
  const rootRoute = createRootRoute({
    component: () => (
      <>
        <SqliteStorageUnavailableBanner />
        <Outlet />
      </>
    ),
  })
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    component: () => null,
  })
  const securityRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/settings/security',
    component: () => <div>Security</div>,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([indexRoute, securityRoute]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  return render(<RouterProvider router={router} />)
}

describe('SqliteStorageUnavailableBanner', () => {
  afterEach(() => {
    act(() => {
      useSqliteStorageAvailabilityStore.setState({
        availability: initialSqliteStorageAvailability,
      })
    })
  })

  it('renders nothing when SqliteStorage is available', () => {
    const { container } = render(<SqliteStorageUnavailableBanner />)
    expect(container.textContent).toBe('')
  })

  it('shows OPFS-oriented copy when OPFS is likely unsupported', () => {
    act(() => {
      useSqliteStorageAvailabilityStore.getState().applySqliteStorageAvailabilityEvent({
        type: SqliteStorageAvailabilityEventType.sqliteStorageOpenFailed,
        lastErrorMessage: 'unit test error',
        opfsLikelyUnsupported: true,
      })
    })
    render(<SqliteStorageUnavailableBanner />)
    expect(screen.getByRole('alert')).toHaveTextContent('App database is not available')
    expect(
      screen.getByText(/Origin Private File System/i),
    ).toBeInTheDocument()
    expect(screen.getByTestId('sqlite-storage-error-detail')).toHaveTextContent(
      'unit test error',
    )
  })

  it('shows broader copy when OPFS probe succeeded but DB failed', () => {
    act(() => {
      useSqliteStorageAvailabilityStore.getState().applySqliteStorageAvailabilityEvent({
        type: SqliteStorageAvailabilityEventType.sqliteStorageOpenFailed,
        lastErrorMessage: 'sqlite failure',
        opfsLikelyUnsupported: false,
      })
    })
    render(<SqliteStorageUnavailableBanner />)
    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(
      screen.getByText(/App database could not be opened/i),
    ).toBeInTheDocument()
    expect(
      screen.queryByText(/Origin Private File System/i),
    ).not.toBeInTheDocument()
  })

  it('says the wallet database in OPFS could not be read when that file is present', async () => {
    act(() => {
      useSqliteStorageAvailabilityStore.getState().applySqliteStorageAvailabilityEvent({
        type: SqliteStorageAvailabilityEventType.accessFailureClassifiedAsUnreadable,
        lastErrorMessage: 'sqlite failure',
      })
    })
    renderUnreadableBanner()
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Unable to read from wallet database in OPFS',
    )
    expect(screen.getByRole('alert')).toHaveTextContent('Delete all app data')
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Restoring a wallet after that requires its seed phrase.',
    )
    expect(screen.getByRole('link', { name: 'Open Security settings' })).toHaveAttribute(
      'href',
      '/settings/security',
    )
    expect(screen.getByTestId('sqlite-storage-error-detail')).toHaveTextContent('sqlite failure')
    expect(screen.queryByText(/could not be opened/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/App database is not available/i)).not.toBeInTheDocument()
  })

  it('does not show raw filesystem paths in the error detail', () => {
    act(() => {
      useSqliteStorageAvailabilityStore.getState().applySqliteStorageAvailabilityEvent({
        type: SqliteStorageAvailabilityEventType.sqliteStorageOpenFailed,
        lastErrorMessage: 'open failed /home/radivis/projects/wallet/bitcoin-codex.sqlite',
        opfsLikelyUnsupported: false,
      })
    })
    render(<SqliteStorageUnavailableBanner />)
    const detail = screen.getByTestId('sqlite-storage-error-detail')
    expect(detail.textContent).not.toContain('/home/radivis')
    expect(detail.textContent).not.toContain('bitcoin-codex.sqlite')
    expect(detail.textContent).toContain('[path]')
  })
})
