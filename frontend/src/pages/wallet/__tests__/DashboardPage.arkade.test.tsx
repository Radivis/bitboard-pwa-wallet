import { describe, it, expect, vi, beforeEach } from 'vitest'
import { screen } from '@testing-library/react'
import { renderWithProviders } from '@/test-utils/test-providers'
import { DashboardPage } from '@/pages/wallet/DashboardPage'
import { useDashboardStore } from '@/stores/dashboardStore'

const arkadeHistoryMock = vi.hoisted(() => vi.fn())
const arkadeBalanceMock = vi.hoisted(() => vi.fn())
const barkHistoryMock = vi.hoisted(() => vi.fn())
const featureStoreState = vi.hoisted(() => ({
  isArkadeEnabled: true,
  isMainnetAccessEnabled: false,
  isLightningEnabled: false,
  isBarkEnabled: false,
}))

let walletStoreState: Record<string, unknown> = {}

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    createFileRoute: (_path: string) => (options: Record<string, unknown>) => ({
      options,
    }),
    useNavigate: () => vi.fn(),
    Link: ({ children }: { children: React.ReactNode }) => <a href="#">{children}</a>,
  }
})

vi.mock('@/stores/featureStore', () => ({
  useFeatureStore: Object.assign(
    (selector: (state: typeof featureStoreState) => unknown) => selector(featureStoreState),
    { getState: () => featureStoreState },
  ),
}))

vi.mock('@/stores/walletStore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/stores/walletStore')>()
  const useWalletStoreMock = (selector: (s: Record<string, unknown>) => unknown) =>
    selector(walletStoreState)
  Object.assign(useWalletStoreMock, {
    getState: () => walletStoreState as ReturnType<typeof actual.useWalletStore.getState>,
  })
  return {
    ...actual,
    useWalletStore: useWalletStoreMock,
    NETWORK_LABELS: actual.NETWORK_LABELS,
  }
})

vi.mock('@/stores/cryptoStore', () => ({
  useCryptoStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({
      syncWallet: vi.fn(),
      getBalance: vi.fn(),
      getTransactionList: vi.fn(),
      exportChangeset: vi.fn(),
    }),
}))

vi.mock('@/hooks/useOnchainDashboardQueries', () => ({
  useOnchainEsploraSyncMetadataQuery: () => ({ data: { isStaleOnchain: false } }),
}))

vi.mock('@/hooks/useOnchainLifecycleSnapshots', () => ({
  useOnchainRailSnapshot: () => ({
    loadPhase: 'loaded',
    syncPhase: 'not-syncing',
    savePhase: 'not-saving',
  }),
  useOnchainLoadLifecycleSnapshot: () => ({
    loadPhase: 'loaded',
    errorMessage: null,
  }),
  useOnchainSyncLifecycleSnapshot: () => ({
    syncPhase: 'not-syncing',
    errorMessage: null,
  }),
}))

vi.mock('@/hooks/useLightningLifecycleSnapshots', () => ({
  useLightningRailSnapshot: () => ({
    loadPhase: 'not-configured',
    syncPhase: 'not-configured',
    savePhase: 'not-configured',
  }),
  useLightningLoadLifecycleSnapshot: () => ({
    loadPhase: 'not-configured',
    errorMessage: null,
  }),
  useLightningSyncLifecycleSnapshot: () => ({
    syncPhase: 'not-configured',
    errorMessage: null,
  }),
}))

vi.mock('@/hooks/useLightningDashboardQueries', () => ({
  useLightningSyncMetadataQuery: () => ({ data: { lastSyncedAt: null } }),
}))

vi.mock('@/hooks/useRailManualSyncMutations', () => ({
  useOnchainIncrementalSyncMutation: () => ({ mutate: vi.fn(), isPending: false }),
  useOnchainFullRescanSyncMutation: () => ({ mutate: vi.fn(), isPending: false }),
  useLightningManualSyncMutation: () => ({ mutate: vi.fn(), isPending: false }),
  useArkadeManualSyncMutation: () => ({ mutate: vi.fn(), isPending: false }),
  useBarkManualSyncMutation: () => ({ mutate: vi.fn(), isPending: false }),
}))

vi.mock('@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator', () => ({
  orchestrateOnchainRetryLoad: vi.fn(),
}))

vi.mock('@/lib/wallet/lifecycle/lightning-load-lifecycle-orchestrator', () => ({
  orchestrateLightningRetryLoad: vi.fn(),
}))

vi.mock('@/hooks/useLightningMutations', () => ({
  useLightningHistoryQuery: () => ({
    data: { payments: [], stalePaymentsAsOf: undefined },
    isPending: false,
  }),
  useLightningBalancesForDashboardQuery: () => ({
    data: undefined,
    isPending: false,
    isSuccess: false,
  }),
  useNavigatorOnline: () => true,
}))

vi.mock('@/hooks/useBarkHistoryQuery', () => ({
  useBarkHistoryQuery: () => barkHistoryMock(),
}))

vi.mock('@/hooks/useArkadeQueries', () => ({
  useArkadeBalanceQuery: () => arkadeBalanceMock(),
  useArkadeHistoryQuery: () => arkadeHistoryMock(),
  useArkadeRecoverableVtxoFeeQuery: () => ({ isLoading: false, data: null }),
  useArkadeRecoverRecoverableVtxosMutation: () => ({ mutate: vi.fn(), isPending: false }),
  useArkadeSignerMigrationMutation: () => ({
    mutate: vi.fn(),
    isPending: false,
    error: null,
  }),
  useArkadeSignerMigrationPartialResultQuery: () => ({ data: null }),
  useArkadeAutonomousModeActive: () => false,
  useArkadeRenewMutation: () => ({ mutate: vi.fn(), isPending: false }),
  useArkadeVtxoExpiryQuery: () => ({
    isLoading: false,
    data: { earliestExpiresAt: null, expiringSoonCount: 0 },
  }),
  useHasPendingBatchIntent: () => false,
  useHasPendingBatchIntentKind: () => false,
  usePendingBatchIntent: () => null,
  usePendingBatchIntents: () => [],
  useArkadeBoardingStatusQuery: () => ({ data: undefined }),
  useArkadeCancelPendingBatchIntentMutation: () => ({ mutate: vi.fn(), isPending: false }),
  useArkadeRetryPendingBatchIntentMutation: () => ({ mutate: vi.fn(), isPending: false }),
}))

vi.mock('@/hooks/useArkadeDashboardQueries', () => ({
  useArkadeSyncMetadataQuery: () => ({ data: { isStaleArkade: false } }),
}))

vi.mock('@/hooks/useArkadeLifecycleSnapshots', () => ({
  useArkadeRailSnapshot: () => ({
    loadPhase: 'loaded',
    syncPhase: 'not-syncing',
    savePhase: 'not-saving',
  }),
  useArkadeLoadLifecycleSnapshot: () => ({
    loadPhase: 'loaded',
    errorMessage: null,
  }),
  useArkadeSyncLifecycleSnapshot: () => ({
    syncPhase: 'not-syncing',
    errorMessage: null,
    warningMessages: [],
  }),
}))

vi.mock('@/lib/wallet/lifecycle/arkade-load-lifecycle-orchestrator', () => ({
  orchestrateArkadeRetryLoad: vi.fn(),
}))

vi.mock('@/hooks/useLabChainStateQuery', () => ({
  useLabChainStateQuery: () => ({ data: null, isPending: false }),
}))

vi.mock('@/hooks/useDashboardActivityPageSize', () => ({
  useDashboardActivityPageSize: () => 10,
}))

vi.mock('@/hooks/useMainnetFiatRatesQuery', () => ({
  useMainnetFiatRatesQuery: () => ({ data: undefined, isPending: false }),
}))

vi.mock('@/lib/wallet/wallet-utils', () => ({
  runIncrementalDashboardWalletSync: vi.fn(),
  runFullScanDashboardWalletSync: vi.fn(),
  retryInitialEsploraSyncWithWalletStatus: vi.fn(),
}))

vi.mock('@/components/WalletUnlock', () => ({
  WalletUnlock: () => <div data-testid="wallet-unlock">Unlock</div>,
}))

vi.mock('@/components/TransactionItem', () => ({
  TransactionItem: ({ transaction }: { transaction: { txid: string } }) => (
    <div data-testid={`tx-${transaction.txid}`}>Transaction</div>
  ),
}))

vi.mock('sonner', () => ({
  toast: { error: vi.fn(), success: vi.fn(), loading: vi.fn(), dismiss: vi.fn() },
}))

describe('DashboardPage Arkade contracts', () => {
  beforeEach(() => {
    useDashboardStore.setState({ networkSwitchLoading: null })
    vi.clearAllMocks()
    walletStoreState = {
      activeWalletId: 1,
      walletStatus: 'unlocked',
      networkMode: 'mutinynet',
      addressType: 'taproot',
      accountId: 0,
      loadedDescriptorWallet: {
        networkMode: 'mutinynet',
        addressType: 'taproot',
        accountId: 0,
      },
      balance: {
        confirmedSats: 0,
        trustedPendingSats: 0,
        untrustedPendingSats: 0,
        immatureSats: 0,
        totalSats: 0,
      },
      currentAddress: 'tb1qtest',
      lastSyncTime: null,
      transactions: [],
      initialSyncErrorMessage: null,
    }
    arkadeBalanceMock.mockReturnValue({
      isLoading: false,
      data: { confirmedSats: 42_000, totalSats: 42_000 },
    })
    arkadeHistoryMock.mockReturnValue({
      isLoading: false,
      data: [],
    })
    featureStoreState.isBarkEnabled = false
    barkHistoryMock.mockReturnValue({
      isLoading: false,
      data: [],
    })
  })

  it('shows Arkade as a sibling card and titles on-chain balance', () => {
    renderWithProviders(<DashboardPage />)
    expect(screen.getByText('On-chain balance')).toBeInTheDocument()
    expect(screen.queryByText('On-chain', { exact: true })).not.toBeInTheDocument()
    const onchainCard = screen.getByText('On-chain balance').closest('[data-slot="design-card"]')
    const arkadeCard = screen.getByTestId('dashboard-arkade-balance-card')
    expect(onchainCard?.contains(arkadeCard)).toBe(false)
    expect(arkadeCard).toHaveAttribute('data-elevation', '1')
  })

  it('DASH-ARK-20 merges Arkade history into activity feed', () => {
    arkadeHistoryMock.mockReturnValue({
      isLoading: false,
      data: [
        {
          direction: 'incoming',
          amountSats: 5_000,
          timestamp: 1_700_000_000,
          txid: 'e2e-arkade-incoming-txid',
          memo: null,
        },
      ],
    })
    renderWithProviders(<DashboardPage />)
    expect(screen.getByTestId('arkade-payment-e2e-arkade-incoming-txid')).toBeInTheDocument()
  })

  it('DASH-ARK-21 shows Arkade activity loading banner', () => {
    arkadeHistoryMock.mockReturnValue({
      isLoading: true,
      data: undefined,
    })
    renderWithProviders(<DashboardPage />)
    expect(screen.getByText('Loading Arkade activity…')).toBeInTheDocument()
  })

  it('BARK-HIST-03 omits Bark movements when Bark is disabled or the network is not signet', () => {
    barkHistoryMock.mockReturnValue({
      isLoading: false,
      data: [
        {
          id: 3,
          status: 'successful',
          subsystemName: 'bark.board',
          subsystemKind: 'board',
          effectiveBalanceSats: 8_000,
          offchainFeeSats: 10,
          createdAtUnixSeconds: 1_700_000_100,
        },
      ],
    })
    const disabled = renderWithProviders(<DashboardPage />)
    expect(screen.queryByTestId('bark-movement-3')).not.toBeInTheDocument()
    disabled.unmount()

    featureStoreState.isBarkEnabled = true
    walletStoreState.networkMode = 'signet'
    walletStoreState.loadedDescriptorWallet = {
      networkMode: 'signet',
      addressType: 'taproot',
      accountId: 0,
    }
    renderWithProviders(<DashboardPage />)
    expect(screen.getByTestId('bark-movement-3')).toBeInTheDocument()
    expect(screen.getByLabelText('Confirmed')).toHaveClass('lucide-circle-check')
    expect(screen.getByTestId('bark-movement-3')).not.toHaveTextContent('Successful')
  })

  it('shows network loading placeholders while a network switch owns the dashboard', () => {
    featureStoreState.isBarkEnabled = true
    useDashboardStore.getState().beginNetworkSwitchLoading(new AbortController().signal, 'signet', true)

    renderWithProviders(<DashboardPage />)

    expect(screen.getAllByText('Loading data for Signet network').length).toBeGreaterThanOrEqual(2)
    expect(screen.getByTestId('arkade-session-loading')).toBeInTheDocument()
    expect(screen.getByTestId('bark-session-loading')).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { name: 'Loading data for Signet network' })).toHaveLength(2)
    expect(screen.queryByTestId('dashboard-onchain-balance-amount')).not.toBeInTheDocument()
    expect(screen.queryByTestId('dashboard-arkade-balance-amount')).not.toBeInTheDocument()
    expect(screen.queryByText(/No activity yet/)).not.toBeInTheDocument()
  })

  it('leaves Arkade and Bark in place during an address-type switch', () => {
    useDashboardStore.getState().beginNetworkSwitchLoading(new AbortController().signal, 'testnet', false)

    renderWithProviders(<DashboardPage />)

    expect(screen.getAllByText('Loading data for Testnet network')).toHaveLength(2)
    expect(screen.queryByTestId('arkade-session-loading')).not.toBeInTheDocument()
    expect(screen.getByTestId('dashboard-arkade-balance-amount')).toBeInTheDocument()
    expect(screen.queryByTestId('bark-session-loading')).not.toBeInTheDocument()
  })

  it('DASH-ARK-30 preserves Arkade balance after remount simulating navigation return', () => {
    const { unmount } = renderWithProviders(<DashboardPage />)
    expect(screen.getByTestId('dashboard-arkade-balance-amount')).toBeInTheDocument()
    unmount()

    arkadeBalanceMock.mockReturnValue({
      isLoading: false,
      isFetching: true,
      data: { confirmedSats: 42_000, totalSats: 42_000 },
    })
    renderWithProviders(<DashboardPage />)
    expect(screen.getByTestId('dashboard-arkade-balance-amount')).toBeInTheDocument()
  })
})
