import { describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithProviders } from '@/test-utils/test-providers'
import {
  ARKADE_OPERATOR_INFO_PATH,
  ArkadeOperatorInfoReviewModal,
} from '@/components/wallet/ArkadeOperatorInfoRedirect'

const navigate = vi.hoisted(() => vi.fn())
const reviewMutate = vi.hoisted(() => vi.fn())
const trustState = vi.hoisted(() => ({
  operatorTrustPending: true,
  reviewingInAutonomous: false,
  pendingDigest: 'digest-b' as string | undefined,
}))
const reviewState = vi.hoisted(() => ({
  isError: false,
  isPending: false,
}))

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    useNavigate: () => navigate,
  }
})

vi.mock('@/hooks/useArkadeQueries', () => ({
  useOperatorTrustStatusQuery: () => ({
    data: {
      operatorTrustPending: trustState.operatorTrustPending,
      reviewingInAutonomous: trustState.reviewingInAutonomous,
      pendingDigest: trustState.pendingDigest,
    },
    isLoading: false,
  }),
  useReviewOperatorConfigInAutonomousMutation: () => ({
    mutate: reviewMutate,
    isPending: reviewState.isPending,
    isError: reviewState.isError,
  }),
}))

function renderModal() {
  return renderWithProviders(<ArkadeOperatorInfoReviewModal />)
}

describe('Arkade operator info review modal', () => {
  it('enters autonomous mode once and Review changes navigates without reopening', async () => {
    navigate.mockClear()
    reviewMutate.mockClear()
    trustState.operatorTrustPending = true
    trustState.reviewingInAutonomous = false
    trustState.pendingDigest = 'digest-b'
    reviewState.isError = false
    const user = userEvent.setup()

    const view = renderModal()

    expect(screen.getByRole('dialog', { name: 'Operator configuration changed' })).toBeInTheDocument()
    expect(
      screen.getByText('The Arkade operator changed its rules. Review of those changes is pending.'),
    ).toBeInTheDocument()
    expect(
      screen.getByText('Arkade requires the Arkade operator for co-signing transactions.'),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        "Without the operator's collaboration, unilateral exit is still possible, but it is costly in transaction fees.",
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByText('Bitcoin Codex has switched to autonomous mode as a safety measure.'),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        'In autonomous mode there is no communication between Bitcoin Codex and the Arkade operator, so sync and Arkade transactions are disabled.',
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByText('Autonomous mode remains active until the new operator changes are accepted.'),
    ).toBeInTheDocument()
    expect(reviewMutate).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Review changes' })).toBeDisabled()

    trustState.reviewingInAutonomous = true
    view.rerender(<ArkadeOperatorInfoReviewModal />)
    expect(screen.getByRole('dialog', { name: 'Operator configuration changed' })).toBeInTheDocument()
    expect(reviewMutate).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Review changes' })).toBeEnabled()

    await user.click(screen.getByRole('button', { name: 'Review changes' }))
    expect(navigate).toHaveBeenCalledTimes(1)
    expect(navigate).toHaveBeenCalledWith({ to: ARKADE_OPERATOR_INFO_PATH })
    expect(
      screen.queryByRole('dialog', { name: 'Operator configuration changed' }),
    ).not.toBeInTheDocument()

    view.rerender(<ArkadeOperatorInfoReviewModal />)
    expect(
      screen.queryByRole('dialog', { name: 'Operator configuration changed' }),
    ).not.toBeInTheDocument()

    trustState.pendingDigest = 'digest-c'
    trustState.reviewingInAutonomous = true
    view.rerender(<ArkadeOperatorInfoReviewModal />)
    expect(screen.getByRole('dialog', { name: 'Operator configuration changed' })).toBeInTheDocument()
    expect(reviewMutate).toHaveBeenCalledTimes(2)
  })

  it('does not open when autonomous review was already persisted', () => {
    navigate.mockClear()
    reviewMutate.mockClear()
    trustState.operatorTrustPending = true
    trustState.reviewingInAutonomous = true
    trustState.pendingDigest = 'digest-b'
    reviewState.isError = false

    renderModal()

    expect(
      screen.queryByRole('dialog', { name: 'Operator configuration changed' }),
    ).not.toBeInTheDocument()
    expect(reviewMutate).not.toHaveBeenCalled()
    expect(navigate).not.toHaveBeenCalled()
  })

  it('dismisses the modal when entering autonomous mode failed', () => {
    navigate.mockClear()
    reviewMutate.mockClear()
    trustState.operatorTrustPending = true
    trustState.reviewingInAutonomous = false
    trustState.pendingDigest = 'digest-failed'
    reviewState.isError = false

    const view = renderModal()
    expect(screen.getByRole('dialog', { name: 'Operator configuration changed' })).toBeInTheDocument()
    expect(reviewMutate).toHaveBeenCalledTimes(1)

    reviewState.isError = true
    view.rerender(<ArkadeOperatorInfoReviewModal />)

    expect(
      screen.queryByRole('dialog', { name: 'Operator configuration changed' }),
    ).not.toBeInTheDocument()
    expect(navigate).not.toHaveBeenCalled()
    expect(reviewMutate).toHaveBeenCalledTimes(1)
  })

  it('enters autonomous mode again the next time the modal opens for that digest', () => {
    reviewMutate.mockClear()
    trustState.operatorTrustPending = true
    trustState.reviewingInAutonomous = false
    trustState.pendingDigest = 'digest-failed'
    reviewState.isError = false

    const view = renderModal()
    reviewState.isError = true
    view.rerender(<ArkadeOperatorInfoReviewModal />)
    expect(
      screen.queryByRole('dialog', { name: 'Operator configuration changed' }),
    ).not.toBeInTheDocument()

    reviewState.isError = false
    view.rerender(<ArkadeOperatorInfoReviewModal />)

    expect(screen.getByRole('dialog', { name: 'Operator configuration changed' })).toBeInTheDocument()
    expect(reviewMutate).toHaveBeenCalledTimes(2)
  })
})
