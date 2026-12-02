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
import { SecureStorageUnavailableBanner } from '@/components/SecureStorageUnavailableBanner'
import { useSecureStorageAvailabilityStore } from '@/stores/secureStorageAvailabilityStore'

function renderUnreadableBanner() {
  const rootRoute = createRootRoute({
    component: () => (
      <>
        <SecureStorageUnavailableBanner />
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

describe('SecureStorageUnavailableBanner', () => {
  afterEach(() => {
    act(() => {
      useSecureStorageAvailabilityStore.setState({
        isAvailable: true,
        lastErrorMessage: null,
        opfsLikelyUnsupported: false,
        walletDatabaseUnreadable: false,
      })
    })
  })

  it('renders nothing when secure storage is available', () => {
    const { container } = render(<SecureStorageUnavailableBanner />)
    expect(container.textContent).toBe('')
  })

  it('shows OPFS-oriented copy when OPFS is likely unsupported', () => {
    act(() => {
      useSecureStorageAvailabilityStore.getState().markUnavailable({
        lastErrorMessage: 'unit test error',
        opfsLikelyUnsupported: true,
      })
    })
    render(<SecureStorageUnavailableBanner />)
    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(
      screen.getByText(/Origin Private File System/i),
    ).toBeInTheDocument()
    expect(screen.getByTestId('secure-storage-error-detail')).toHaveTextContent(
      'unit test error',
    )
  })

  it('shows broader copy when OPFS probe succeeded but DB failed', () => {
    act(() => {
      useSecureStorageAvailabilityStore.getState().markUnavailable({
        lastErrorMessage: 'sqlite failure',
        opfsLikelyUnsupported: false,
      })
    })
    render(<SecureStorageUnavailableBanner />)
    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(
      screen.getByText(/Secure storage could not be opened/i),
    ).toBeInTheDocument()
    expect(
      screen.queryByText(/Origin Private File System/i),
    ).not.toBeInTheDocument()
  })

  it('says the wallet database in OPFS could not be read when that file is present', async () => {
    act(() => {
      useSecureStorageAvailabilityStore.getState().markWalletDatabaseUnreadable('sqlite failure')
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
    expect(screen.getByTestId('secure-storage-error-detail')).toHaveTextContent('sqlite failure')
    expect(screen.queryByText(/could not be opened/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/Secure storage is not available/i)).not.toBeInTheDocument()
  })

  it('does not show raw filesystem paths in the error detail', () => {
    act(() => {
      useSecureStorageAvailabilityStore.getState().markUnavailable({
        lastErrorMessage:
          'open failed /home/radivis/projects/wallet/bitboard.sqlite',
        opfsLikelyUnsupported: false,
      })
    })
    render(<SecureStorageUnavailableBanner />)
    const detail = screen.getByTestId('secure-storage-error-detail')
    expect(detail.textContent).not.toContain('/home/radivis')
    expect(detail.textContent).not.toContain('bitboard.sqlite')
    expect(detail.textContent).toContain('[path]')
  })
})
