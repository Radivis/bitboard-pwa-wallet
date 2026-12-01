import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { SecureStorageUnavailableBanner } from '@/components/SecureStorageUnavailableBanner'
import { useSecureStorageAvailabilityStore } from '@/stores/secureStorageAvailabilityStore'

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

  it('says the wallet database in OPFS could not be read when that file is present', () => {
    act(() => {
      useSecureStorageAvailabilityStore.getState().markWalletDatabaseUnreadable('sqlite failure')
    })
    render(<SecureStorageUnavailableBanner />)
    expect(screen.getByRole('alert')).toHaveTextContent('Unable to read from wallet database in OPFS')
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The wallet database file is in OPFS, but reading it failed.',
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
