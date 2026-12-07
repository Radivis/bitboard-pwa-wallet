import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ArkadeOperatorInfoPage } from '@/pages/wallet/ArkadeOperatorInfoPage'
import { renderWithProviders } from '@/test-utils/test-providers'
import type { ArkadeOperatorInfoField } from '@/workers/arkade-api'

const acceptMutate = vi.hoisted(() => vi.fn())
const trustState = vi.hoisted(() => ({
  operatorTrustPending: false,
  reviewingInAutonomous: false,
  isFetching: false,
}))
const infoState = vi.hoisted(() => ({
  isPending: false,
  isError: false,
  isSuccess: true,
  data: {
    acceptedFields: [] as ArkadeOperatorInfoField[],
    pendingFields: undefined as ArkadeOperatorInfoField[] | undefined,
  } as
    | {
        acceptedFields: ArkadeOperatorInfoField[]
        pendingFields?: ArkadeOperatorInfoField[]
      }
    | undefined,
}))

const acceptedFields: ArkadeOperatorInfoField[] = [
  { fieldKey: 'digest', fieldLabel: 'Config digest', value: 'digest-a' },
  { fieldKey: 'network', fieldLabel: 'Network', value: 'signet' },
  { fieldKey: 'session_duration', fieldLabel: 'Session duration (seconds)', value: '600' },
]
const pendingFields: ArkadeOperatorInfoField[] = [
  { fieldKey: 'digest', fieldLabel: 'Config digest', value: 'digest-b' },
  { fieldKey: 'network', fieldLabel: 'Network', value: 'signet' },
  { fieldKey: 'session_duration', fieldLabel: 'Session duration (seconds)', value: '900' },
]

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    Link: ({
      children,
      to,
      ...props
    }: {
      children: React.ReactNode
      to?: string
    }) => (
      <a href={to ?? '#'} {...props}>
        {children}
      </a>
    ),
  }
})

vi.mock('@/stores/featureStore', () => ({
  useFeatureStore: Object.assign(
    (selector: (state: Record<string, unknown>) => unknown) =>
      selector({ isArkadeEnabled: true, isMainnetAccessEnabled: false }),
    {
      getState: () => ({ isArkadeEnabled: true, isMainnetAccessEnabled: false }),
    },
  ),
}))

vi.mock('@/stores/walletStore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/stores/walletStore')>()
  const state = {
    ...actual.useWalletStore.getState(),
    networkMode: 'mutinynet' as const,
    committedNetworkMode: 'mutinynet' as const,
  }
  return {
    ...actual,
    useWalletStore: Object.assign(
      (selector: (walletState: typeof state) => unknown) => selector(state),
      { getState: () => state },
    ),
  }
})

vi.mock('@/hooks/useArkadeQueries', () => ({
  useOperatorTrustStatusQuery: () => ({
    data: {
      operatorTrustPending: trustState.operatorTrustPending,
      reviewingInAutonomous: trustState.reviewingInAutonomous,
    },
    isFetching: trustState.isFetching,
    isLoading: false,
    isPending: false,
    isSuccess: true,
  }),
  useOperatorInfoViewQuery: () => ({
    isPending: infoState.isPending,
    isLoading: infoState.isPending,
    isError: infoState.isError,
    isSuccess: infoState.isSuccess,
    data: infoState.data,
  }),
  useAcceptOperatorConfigMutation: () => ({
    mutate: acceptMutate,
    isPending: false,
  }),
}))

describe('Arkade operator info page', () => {
  beforeEach(() => {
    acceptMutate.mockClear()
    trustState.operatorTrustPending = false
    trustState.reviewingInAutonomous = false
    trustState.isFetching = false
    infoState.isPending = false
    infoState.isError = false
    infoState.isSuccess = true
    infoState.data = { acceptedFields, pendingFields: undefined }
  })

  it('shows the cached operator info when nothing is pending', () => {
    renderWithProviders(<ArkadeOperatorInfoPage />)

    expect(screen.getByRole('heading', { name: 'Operator info' })).toBeInTheDocument()
    expect(screen.getByTestId('arkade-operator-info-accepted')).toHaveTextContent('digest-a')
    expect(screen.queryByRole('heading', { name: 'Incoming operator info' })).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Trust Arkade operator and accept changes' }),
    ).not.toBeInTheDocument()
    const backLinks = screen.getAllByRole('link', { name: 'Back to management' })
    expect(backLinks).toHaveLength(2)
    const accepted = screen.getByTestId('arkade-operator-info-accepted')
    expect(
      backLinks[0].compareDocumentPosition(accepted) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(
      accepted.compareDocumentPosition(backLinks[1]) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    for (const link of backLinks) {
      expect(link).toHaveAttribute('href', '/wallet/management')
      expect(link.querySelector('.lucide-arrow-left')).toBeNull()
    }
  })

  it('says when no operator info is cached yet', () => {
    infoState.data = { acceptedFields: [] }
    renderWithProviders(<ArkadeOperatorInfoPage />)
    expect(screen.getByText('No operator info is cached yet.')).toBeInTheDocument()
  })

  it('shows incoming operator info above the previous version and marks changed rows', () => {
    trustState.operatorTrustPending = true
    trustState.reviewingInAutonomous = true
    infoState.data = { acceptedFields, pendingFields }
    renderWithProviders(<ArkadeOperatorInfoPage />)

    const differences = screen.getByRole('heading', { name: 'Operator info differences' })
    const incoming = screen.getByRole('heading', { name: 'Incoming operator info' })
    const previous = screen.getByRole('heading', { name: 'Previous operator info' })
    expect(differences.compareDocumentPosition(incoming) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(incoming.compareDocumentPosition(previous) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    const digestDifference = screen.getByTestId('arkade-operator-info-difference-digest')
    const previousDigest = within(digestDifference).getByText('digest-a')
    const nextDigest = within(digestDifference).getByText('digest-b')
    expect(
      previousDigest.compareDocumentPosition(nextDigest) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(screen.queryByTestId('arkade-operator-info-difference-network')).not.toBeInTheDocument()

    const incomingTable = screen.getByTestId('arkade-operator-info-incoming')
    const previousTable = screen.getByTestId('arkade-operator-info-previous')
    const incomingCard = incomingTable.closest('[data-slot="design-card"]')
    const previousCard = previousTable.closest('[data-slot="design-card"]')
    expect(incomingCard).toContainElement(incoming)
    expect(previousCard).toContainElement(previous)
    expect(incomingCard?.className).toContain('--design-status-info-surface')
    expect(previousCard?.className).toContain('--design-surface-card')
    expect(previousCard?.className).not.toContain('--design-status-info-surface')
    const digestDifferenceCard = digestDifference.closest('[data-slot="design-card"]')
    expect(digestDifferenceCard?.className).toContain('--design-status-warning-surface')
    expect(incomingTable.parentElement?.className ?? '').not.toMatch(/\bborder\b/)
    expect(incomingTable.querySelector('thead')?.className ?? '').not.toMatch(/border|bg-muted/)
    expect(incomingTable.querySelector('tbody tr')?.className ?? '').not.toMatch(/border/)
    expect(previousTable.parentElement?.className ?? '').not.toMatch(/\bborder\b/)
    expect(incoming.compareDocumentPosition(previousTable) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(incomingTable).toHaveTextContent('digest-b')
    expect(previousTable).toHaveTextContent('digest-a')
    const digestRow = Array.from(incomingTable.querySelectorAll('tr')).find((row) =>
      row.textContent?.includes('Config digest'),
    )
    expect(digestRow).toBeTruthy()
    const changedTag = within(digestRow as HTMLElement).getByText('Changed')
    expect(changedTag).toHaveAttribute('data-slot', 'design-tag')
    expect(changedTag.className).not.toContain('hover:bg-[var(--design-nav-background-hover)]')
  })

  it('offers accept at the top and bottom while a change is pending', async () => {
    trustState.operatorTrustPending = true
    trustState.reviewingInAutonomous = true
    infoState.data = { acceptedFields, pendingFields }
    const user = userEvent.setup()
    renderWithProviders(<ArkadeOperatorInfoPage />)

    expect(
      screen.queryByRole('button', { name: 'Review changes safely in autonomous mode' }),
    ).not.toBeInTheDocument()
    expect(screen.getByText(/Autonomous mode is on/)).toBeInTheDocument()

    const acceptButtons = screen.getAllByRole('button', {
      name: 'Trust Arkade operator and accept changes',
    })
    expect(acceptButtons).toHaveLength(2)
    const leaveLinks = screen.getAllByRole('link', {
      name: 'Leave changes pending and return to management',
    })
    expect(leaveLinks).toHaveLength(2)
    const differences = screen.getByRole('heading', { name: 'Operator info differences' })
    const previous = screen.getByRole('heading', { name: 'Previous operator info' })
    expect(
      acceptButtons[0].compareDocumentPosition(differences) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(
      previous.compareDocumentPosition(acceptButtons[1]) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()

    for (const button of acceptButtons) {
      expect(button).toHaveAttribute('data-type', 'primary')
      expect(button.querySelector('.lucide-badge-check')).not.toBeNull()
    }
    for (const link of leaveLinks) {
      expect(link).toHaveAttribute('href', '/wallet/management')
      expect(link.querySelector('.lucide-arrow-left')).not.toBeNull()
    }

    await user.click(acceptButtons[0])
    expect(acceptMutate).toHaveBeenCalledTimes(1)
  })

  it('keeps the settled operator info when a stale pending list is still cached', () => {
    trustState.operatorTrustPending = false
    infoState.data = { acceptedFields, pendingFields }
    renderWithProviders(<ArkadeOperatorInfoPage />)

    expect(screen.getByTestId('arkade-operator-info-accepted')).toHaveTextContent('digest-a')
    expect(screen.queryByRole('heading', { name: 'Incoming operator info' })).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Trust Arkade operator and accept changes' }),
    ).not.toBeInTheDocument()
    expect(screen.queryByText(/Autonomous mode is on/)).not.toBeInTheDocument()
  })

  it('shows an error when a pending review is not in autonomous mode', () => {
    trustState.operatorTrustPending = true
    trustState.reviewingInAutonomous = false
    trustState.isFetching = false
    infoState.data = { acceptedFields, pendingFields }
    renderWithProviders(<ArkadeOperatorInfoPage />)

    expect(screen.getByText('Autonomous mode did not start. Accept stays unavailable.')).toBeInTheDocument()
    expect(screen.queryByText(/Autonomous mode is on/)).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Operator info differences' })).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Trust Arkade operator and accept changes' }),
    ).not.toBeInTheDocument()
  })

  it('shows loading while a pending review is still entering autonomous mode', () => {
    trustState.operatorTrustPending = true
    trustState.reviewingInAutonomous = false
    trustState.isFetching = true
    infoState.data = { acceptedFields, pendingFields }
    renderWithProviders(<ArkadeOperatorInfoPage />)

    expect(screen.getAllByText('Loading operator info…').length).toBeGreaterThan(0)
    expect(
      screen.queryByRole('button', { name: 'Trust Arkade operator and accept changes' }),
    ).not.toBeInTheDocument()
    expect(screen.queryByText(/Autonomous mode is on/)).not.toBeInTheDocument()
  })

  it('disables accept and shows an error when operator info fails to load', () => {
    trustState.operatorTrustPending = true
    trustState.reviewingInAutonomous = true
    infoState.isSuccess = false
    infoState.isError = true
    infoState.data = undefined
    renderWithProviders(<ArkadeOperatorInfoPage />)

    expect(screen.getByText(/Operator info could not be loaded/)).toBeInTheDocument()
    expect(screen.queryByText(/No field-level differences/)).not.toBeInTheDocument()
    for (const button of screen.getAllByRole('button', {
      name: 'Trust Arkade operator and accept changes',
    })) {
      expect(button).toBeDisabled()
    }
  })

  it('disables accept while operator info is still loading', () => {
    trustState.operatorTrustPending = true
    trustState.reviewingInAutonomous = true
    infoState.isPending = true
    infoState.isSuccess = false
    infoState.data = undefined
    renderWithProviders(<ArkadeOperatorInfoPage />)

    expect(screen.getAllByText('Loading operator info…').length).toBeGreaterThan(0)
    for (const button of screen.getAllByRole('button', {
      name: 'Trust Arkade operator and accept changes',
    })) {
      expect(button).toBeDisabled()
    }
  })
})
