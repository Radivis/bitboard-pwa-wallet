import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import { renderWithProviders } from '@/test-utils/test-providers'
import { ARKADE_INFOMODE_IDS } from '@/lib/arkade/arkade-infomode'
import { ArkadeExitSection } from '@/components/wallet/ArkadeExitSection'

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
    activeWalletId: 1,
    currentAddress: 'tb1qexample',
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

const unilateralExitState = vi.hoisted(() => ({ inProgress: false }))

vi.mock('@/hooks/useHasUnilateralExitInProgress', () => ({
  useHasUnilateralExitInProgress: () => ({
    hasUnilateralExitInProgress: unilateralExitState.inProgress,
  }),
}))

vi.mock('@/hooks/useArkadeQueries', () => ({
  useArkadeBalanceQuery: () => ({
    isLoading: false,
    data: { confirmedSats: 1000, totalSats: 1000 },
  }),
  useArkadeDelegateInfoQuery: () => ({ data: null }),
  useArkadeRenewMutation: () => ({ mutate: vi.fn(), isPending: false }),
  useArkadeExitCandidatesQuery: () => ({ data: [], isLoading: false }),
  useArkadeBumperInfoQuery: () => ({ data: null, isLoading: false }),
  useArkadeOffboardMutation: () => ({ mutate: vi.fn(), isPending: false }),
  useArkadeOffboardFeeQuery: () => ({
    isLoading: false,
    isError: false,
    data: {
      txFeeRate: '2',
      intentFeeConfigured: {
        offchainInput: true,
        onchainInput: false,
        offchainOutput: false,
        onchainOutput: true,
      },
      estimatedTotalFeeSats: 500,
      estimatedReceiveSats: 99_500,
    },
  }),
  useArkadeCompleteUnilateralExitMutation: () => ({ mutate: vi.fn(), isPending: false }),
  useArkadeUnilateralExitsInProgressQuery: () => ({ data: [], isLoading: false }),
  useArkadeUnilateralExitCompletionFeeQuery: () => ({ data: undefined, isLoading: false }),
  useArkadeAutonomousModeActive: () => false,
  useHasPendingBatchIntent: () => false,
  useHasPendingBatchIntentKind: () => false,
  usePendingBatchIntent: () => null,
  usePendingBatchIntents: () => [],
}))

vi.mock('@tanstack/react-query', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-query')>()
  return {
    ...actual,
    useQuery: () => ({ data: 'tark1qtest', isLoading: false }),
  }
})

vi.mock('@/lib/arkade/arkade-session-service', () => ({
  openArkadeSessionForWallet: vi.fn(),
}))

vi.mock('@/workers/arkade-factory', () => ({
  getArkadeWorker: () => ({ getAddress: vi.fn() }),
}))

describe('ArkadeExitSection', () => {
  beforeEach(() => {
    unilateralExitState.inProgress = false
  })

  it('shows start unilateral exit as tertiary', () => {
    const { container } = renderWithProviders(<ArkadeExitSection />)
    const startExit = screen.getByRole('link', { name: 'Start unilateral exit' })
    expect(startExit).toHaveAttribute('data-type', 'tertiary')
    expect(startExit.querySelector('svg')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Complete unilateral exit' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Offboard' })).not.toBeInTheDocument()
    expect(screen.queryByText('Learn about exits')).not.toBeInTheDocument()
    expect(screen.queryByText('Offboard')).not.toBeInTheDocument()
    expect(
      container.querySelector(`[data-infomode-id="${ARKADE_INFOMODE_IDS.unilateralExit}"]`),
    ).not.toBeNull()
  })

  it('promotes the unilateral control to primary and shows complete while an exit is in progress', () => {
    unilateralExitState.inProgress = true
    renderWithProviders(<ArkadeExitSection />)
    const controlExit = screen.getByRole('link', { name: 'Control unilateral exit' })
    expect(controlExit).toHaveAttribute('data-type', 'primary')
    expect(controlExit.querySelector('svg')).toBeInTheDocument()
    const completeExit = screen.getByRole('link', { name: 'Complete unilateral exit' })
    expect(completeExit).toHaveAttribute('data-type', 'secondary')
    expect(completeExit.querySelector('svg')).toBeInTheDocument()
  })
})
