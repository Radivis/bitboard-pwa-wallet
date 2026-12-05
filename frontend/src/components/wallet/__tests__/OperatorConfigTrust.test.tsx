import { describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import { renderWithProviders } from '@/test-utils/test-providers'
import { ArkadeOperatorTrustGate } from '@/components/wallet/ArkadeOperatorTrustGate'
import { ArkadeAutonomousModeSwitch } from '@/components/wallet/ArkadeAutonomousModeSwitch'
import { ARKADE_OPERATOR_INFO_PATH } from '@/components/wallet/ArkadeOperatorInfoRedirect'

let operatorTrustReviewingInAutonomous = false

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

vi.mock('@/hooks/useArkadeQueries', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/hooks/useArkadeQueries')>()
  return {
    ...actual,
    useOperatorTrustStatusQuery: () => ({
      data: {
        operatorTrustPending: true,
        reviewingInAutonomous: operatorTrustReviewingInAutonomous,
      },
      isLoading: false,
    }),
    useArkadeAutonomousModeStatusQuery: () => ({
      data: {
        active: true,
        eligibleCount: 1,
        materialsReadyCount: 1,
        materialsMissingCount: 0,
        cachedOperatorInfoPresent: true,
        operatorTrustPending: true,
        canExitAutonomous: false,
      },
      isLoading: false,
    }),
    useArkadeAutonomousModeMutation: () => ({
      mutate: vi.fn(),
      isPending: false,
    }),
  }
})

describe('Operator config trust UI', () => {
  it('links the pending notice to operator info without accept', () => {
    operatorTrustReviewingInAutonomous = false
    renderWithProviders(<ArkadeOperatorTrustGate />)

    expect(screen.getByTestId('arkade-operator-trust-pending-banner')).toBeInTheDocument()
    expect(screen.getByText('Operator configuration changed')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Review operator info' })).toHaveAttribute(
      'href',
      ARKADE_OPERATOR_INFO_PATH,
    )
    expect(
      screen.queryByRole('button', { name: 'Trust Arkade operator and accept changes' }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Review changes safely in autonomous mode' }),
    ).not.toBeInTheDocument()
  })

  it('links the autonomous review notice to operator info without accept', () => {
    operatorTrustReviewingInAutonomous = true
    renderWithProviders(<ArkadeOperatorTrustGate />)

    expect(screen.getByTestId('arkade-operator-trust-review-banner')).toBeInTheDocument()
    expect(screen.getByText('Operator configuration review in progress')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Review operator info' })).toHaveAttribute(
      'href',
      ARKADE_OPERATOR_INFO_PATH,
    )
    expect(
      screen.queryByRole('button', { name: 'Trust Arkade operator and accept changes' }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Continue review safely in autonomous mode' }),
    ).not.toBeInTheDocument()
  })

  it('disables autonomous switch off while operator trust is pending', () => {
    renderWithProviders(<ArkadeAutonomousModeSwitch />)
    expect(screen.getByRole('button', { name: 'Off' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'On' })).toBeDisabled()
    expect(screen.getByText(/accept operator changes before leaving autonomous mode/i)).toBeInTheDocument()
  })
})
