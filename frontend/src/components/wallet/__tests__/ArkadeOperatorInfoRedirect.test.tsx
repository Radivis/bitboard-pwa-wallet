import { describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '@/test-utils/test-providers'
import {
  ARKADE_OPERATOR_INFO_PATH,
  ArkadeOperatorInfoRedirect,
} from '@/components/wallet/ArkadeOperatorInfoRedirect'

const navigate = vi.hoisted(() => vi.fn())
const locationState = vi.hoisted(() => ({ pathname: '/wallet/dashboard' }))
const trustState = vi.hoisted(() => ({
  operatorTrustPending: true,
  reviewingInAutonomous: false,
  pendingDigest: 'digest-b' as string | undefined,
}))

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    useNavigate: () => navigate,
    useLocation: (options?: { select?: (location: { pathname: string }) => unknown }) =>
      options?.select != null ? options.select(locationState) : locationState,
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
}))

describe('Arkade operator info redirect', () => {
  it('navigates once per pending digest and does not navigate again after the user leaves', () => {
    navigate.mockClear()
    locationState.pathname = '/wallet/dashboard'
    trustState.operatorTrustPending = true
    trustState.reviewingInAutonomous = false
    trustState.pendingDigest = 'digest-b'

    const view = renderWithProviders(<ArkadeOperatorInfoRedirect />)
    expect(navigate).toHaveBeenCalledTimes(1)
    expect(navigate).toHaveBeenCalledWith({ to: ARKADE_OPERATOR_INFO_PATH })

    locationState.pathname = '/wallet/management'
    view.rerender(<ArkadeOperatorInfoRedirect />)
    expect(navigate).toHaveBeenCalledTimes(1)

    trustState.pendingDigest = 'digest-c'
    locationState.pathname = '/wallet/dashboard'
    view.rerender(<ArkadeOperatorInfoRedirect />)
    expect(navigate).toHaveBeenCalledTimes(2)
    expect(navigate).toHaveBeenLastCalledWith({ to: ARKADE_OPERATOR_INFO_PATH })
  })

  it('does not navigate when the user is already reviewing in autonomous mode', () => {
    navigate.mockClear()
    locationState.pathname = '/wallet/management'
    trustState.operatorTrustPending = true
    trustState.reviewingInAutonomous = true
    trustState.pendingDigest = 'digest-b'

    const view = renderWithProviders(<ArkadeOperatorInfoRedirect />)
    expect(navigate).not.toHaveBeenCalled()

    locationState.pathname = '/wallet/dashboard'
    view.rerender(<ArkadeOperatorInfoRedirect />)
    expect(navigate).not.toHaveBeenCalled()
  })

  it('remembers a digest already seen on the operator info page', () => {
    navigate.mockClear()
    locationState.pathname = ARKADE_OPERATOR_INFO_PATH
    trustState.operatorTrustPending = true
    trustState.reviewingInAutonomous = false
    trustState.pendingDigest = 'digest-seen'

    const view = renderWithProviders(<ArkadeOperatorInfoRedirect />)
    expect(navigate).not.toHaveBeenCalled()

    locationState.pathname = '/wallet/dashboard'
    view.rerender(<ArkadeOperatorInfoRedirect />)
    expect(navigate).not.toHaveBeenCalled()
  })
})
