import { describe, it, expect, vi, beforeEach } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithProviders } from '@/test-utils/test-providers'

const mockNavigate = vi.fn()
vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    useNavigate: () => mockNavigate,
    Link: ({ children, to }: { children: React.ReactNode; to: string }) => (
      <a href={to}>{children}</a>
    ),
  }
})

import { SetAppPasswordModal } from '@/components/SetAppPasswordModal'

const mockBeginWalletSecretsSession = vi.fn().mockResolvedValue(undefined)
vi.mock('@/lib/wallet/wallet-secrets-session', () => ({
  beginWalletSecretsSession: (password: string) => mockBeginWalletSecretsSession(password),
}))

const dbMocks = vi.hoisted(() => ({
  generateAndPersistNearZeroSession: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/db/database', () => ({
  ensureSchemaAndDataMigrated: vi.fn().mockResolvedValue(undefined),
  getDatabase: vi.fn().mockReturnValue({}),
}))

vi.mock('@/db/near-zero-security', () => ({
  generateAndPersistNearZeroSession: (...args: unknown[]) =>
    dbMocks.generateAndPersistNearZeroSession(...args),
}))

vi.mock('@/components/PasswordStrengthIndicator', () => ({
  PasswordStrengthIndicator: () => <div data-testid="password-strength" />,
}))

vi.mock('@/components/design/DesignInfomodeToggle', () => ({
  DesignInfomodeToggle: () => <button type="button" aria-label="Turn on infomode" />,
}))

describe('SetAppPasswordModal', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockNavigate.mockClear()
    mockBeginWalletSecretsSession.mockClear()
    dbMocks.generateAndPersistNearZeroSession.mockClear()
    dbMocks.generateAndPersistNearZeroSession.mockResolvedValue(undefined)
  })

  it('offers near-zero security mode opt-in', () => {
    renderWithProviders(<SetAppPasswordModal open />)
    expect(screen.getByRole('region', { name: 'Near-zero security mode' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Use near-zero security mode' })).toBeInTheDocument()
  })

  it('shows funds loss warning about password recovery and mnemonic backup', () => {
    renderWithProviders(<SetAppPasswordModal open />)

    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(screen.getByText(/Bitcoin Codex cannot recover your app password/i)).toBeInTheDocument()
    expect(screen.getByText(/permanently lose access to your funds/i)).toBeInTheDocument()
  })

  it('shows mismatch when confirm differs', async () => {
    const user = userEvent.setup()
    renderWithProviders(<SetAppPasswordModal open />)

    await user.type(screen.getByLabelText('Password'), 'password123')
    await user.type(screen.getByLabelText('Confirm password'), 'different')

    expect(screen.getByText('Passwords do not match')).toBeInTheDocument()
  })

  it('Continue disabled when password too short', async () => {
    const user = userEvent.setup()
    renderWithProviders(<SetAppPasswordModal open />)

    await user.type(screen.getByLabelText('Password'), 'short')
    await user.type(screen.getByLabelText('Confirm password'), 'short')

    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled()
  })

  it('Continue disabled when matching passwords are below minimum length', async () => {
    const user = userEvent.setup()
    renderWithProviders(<SetAppPasswordModal open />)

    await user.type(screen.getByLabelText('Password'), 'password123')
    await user.type(screen.getByLabelText('Confirm password'), 'password123')

    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled()
  })

  it('close button navigates back to setup', async () => {
    const user = userEvent.setup()
    renderWithProviders(<SetAppPasswordModal open />)

    await user.click(screen.getByRole('button', { name: 'Back to setup' }))

    expect(mockNavigate).toHaveBeenCalledWith({ to: '/wallet/setup' })
  })

  it('submits matching passwords of at least 12 chars and starts wallet secrets session', async () => {
    const user = userEvent.setup()
    renderWithProviders(<SetAppPasswordModal open />)

    await user.type(screen.getByLabelText('Password'), 'validpassword123')
    await user.type(screen.getByLabelText('Confirm password'), 'validpassword123')
    await user.click(screen.getByRole('button', { name: 'Continue' }))

    expect(mockBeginWalletSecretsSession).toHaveBeenCalledWith('validpassword123')
  })

  it('shows an error when starting wallet secrets session fails', async () => {
    const user = userEvent.setup()
    mockBeginWalletSecretsSession.mockRejectedValueOnce(new Error('Wallet secrets session is already active'))
    renderWithProviders(<SetAppPasswordModal open />)

    await user.type(screen.getByLabelText('Password'), 'validpassword123')
    await user.type(screen.getByLabelText('Confirm password'), 'validpassword123')
    await user.click(screen.getByRole('button', { name: 'Continue' }))

    expect(await screen.findByText('Wallet secrets session is already active')).toBeInTheDocument()
  })

  it('near-zero opt-in notifies parent after the secrets session starts', async () => {
    const user = userEvent.setup()
    const onSessionStarted = vi.fn()
    renderWithProviders(<SetAppPasswordModal open onSessionStarted={onSessionStarted} />)

    await user.click(screen.getByRole('button', { name: 'Use near-zero security mode' }))

    await waitFor(() => {
      expect(dbMocks.generateAndPersistNearZeroSession).toHaveBeenCalledTimes(1)
    })
    expect(onSessionStarted).toHaveBeenCalledTimes(1)
  })

  it('prevents duplicate submit while session start is in flight', async () => {
    const user = userEvent.setup()
    let resolveBegin: (() => void) | null = null
    const pendingBeginPromise = new Promise<void>((resolve) => {
      resolveBegin = resolve
    })
    mockBeginWalletSecretsSession.mockReturnValueOnce(pendingBeginPromise)

    renderWithProviders(<SetAppPasswordModal open />)
    await user.type(screen.getByLabelText('Password'), 'validpassword123')
    await user.type(screen.getByLabelText('Confirm password'), 'validpassword123')

    const continueButton = screen.getByRole('button', { name: 'Continue' })
    await user.click(continueButton)
    await user.click(continueButton)

    expect(mockBeginWalletSecretsSession).toHaveBeenCalledTimes(1)
    expect(continueButton).toBeDisabled()

    resolveBegin?.()
    await waitFor(() => expect(continueButton).toBeEnabled())
  })
})
