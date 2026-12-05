import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ArkadeOperatorInfoPage } from '@/pages/wallet/ArkadeOperatorInfoPage'
import { renderWithProviders } from '@/test-utils/test-providers'
import type { ArkadeOperatorInfoField } from '@/workers/arkade-api'

const reviewMutate = vi.hoisted(() => vi.fn())
const acceptMutate = vi.hoisted(() => vi.fn())
const trustState = vi.hoisted(() => ({
  operatorTrustPending: false,
  reviewingInAutonomous: false,
}))
const infoState = vi.hoisted(() => ({
  isPending: false,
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
    isLoading: false,
  }),
  useOperatorInfoViewQuery: () => ({
    isPending: infoState.isPending,
    isLoading: infoState.isPending,
    data: infoState.data,
  }),
  useReviewOperatorConfigInAutonomousMutation: () => ({
    mutate: reviewMutate,
    isPending: false,
  }),
  useAcceptOperatorConfigMutation: () => ({
    mutate: acceptMutate,
    isPending: false,
  }),
}))

describe('Arkade operator info page', () => {
  beforeEach(() => {
    reviewMutate.mockClear()
    acceptMutate.mockClear()
    trustState.operatorTrustPending = false
    trustState.reviewingInAutonomous = false
    infoState.isPending = false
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
    expect(screen.getByRole('link', { name: 'Back to management' })).toHaveAttribute(
      'href',
      '/wallet/management',
    )
  })

  it('says when no operator info is cached yet', () => {
    infoState.data = { acceptedFields: [] }
    renderWithProviders(<ArkadeOperatorInfoPage />)
    expect(screen.getByText('No operator info is cached yet.')).toBeInTheDocument()
  })

  it('shows incoming operator info above the previous version and marks changed rows', () => {
    trustState.operatorTrustPending = true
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

  it('focuses review until autonomous review is chosen, and routes both actions', async () => {
    trustState.operatorTrustPending = true
    infoState.data = { acceptedFields, pendingFields }
    const user = userEvent.setup()
    renderWithProviders(<ArkadeOperatorInfoPage />)

    const reviewButton = screen.getByRole('button', {
      name: 'Review changes safely in autonomous mode',
    })
    const acceptButton = screen.getByRole('button', {
      name: 'Trust Arkade operator and accept changes',
    })
    expect(reviewButton).toHaveFocus()
    expect(acceptButton).toHaveAttribute('data-type', 'secondary')

    await user.click(reviewButton)
    expect(reviewMutate).toHaveBeenCalled()
    await user.click(acceptButton)
    expect(acceptMutate).toHaveBeenCalled()
  })

  it('does not focus review after autonomous review has started', () => {
    trustState.operatorTrustPending = true
    trustState.reviewingInAutonomous = true
    infoState.data = { acceptedFields, pendingFields }
    renderWithProviders(<ArkadeOperatorInfoPage />)

    expect(
      screen.getByRole('button', { name: 'Review changes safely in autonomous mode' }),
    ).not.toHaveFocus()
    expect(
      screen.getByRole('button', { name: 'Trust Arkade operator and accept changes' }),
    ).toBeInTheDocument()
  })
})
