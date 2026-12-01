import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import { ArkadeVtxoViewerPage } from '@/pages/wallet/ArkadeVtxoViewerPage'
import { renderWithProviders } from '@/test-utils/test-providers'
import type { VtxoExitChildSnapshotMap } from '@/lib/wallet/lifecycle/unilateral-exit/vtxo-exit-machine-types'
import type {
  ArkadeVtxoListResult,
  ArkadeVtxoRowBase,
} from '@/workers/arkade-api'

const walletStoreState = vi.hoisted(() => ({
  networkMode: 'mutinynet' as const,
}))

const vtxoListQueryMock = vi.hoisted(() =>
  vi.fn(() => ({
    data: undefined as ArkadeVtxoListResult | undefined,
    isLoading: false,
  })),
)

const vtxoExitSnapshotsMock = vi.hoisted(() =>
  vi.fn((): VtxoExitChildSnapshotMap => ({})),
)

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    Link: ({ children }: { children: React.ReactNode }) => <a href="#">{children}</a>,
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
  const useWalletStoreMock = (selector: (state: typeof walletStoreState) => unknown) =>
    selector(walletStoreState)
  Object.assign(useWalletStoreMock, {
    getState: () => walletStoreState,
  })
  return {
    ...actual,
    useWalletStore: useWalletStoreMock,
    selectCommittedNetworkMode: (state: typeof walletStoreState) => state.networkMode,
  }
})

vi.mock('@/hooks/useArkadeQueries', () => ({
  useArkadeVtxoListQuery: () => vtxoListQueryMock(),
}))

vi.mock('@/hooks/useArkadeLifecycleSnapshots', () => ({
  useArkadeRailSnapshot: () => ({ syncPhase: 'idle' }),
  useArkadeLoadLifecycleSnapshot: () => ({ loadPhase: 'ready' }),
  useArkadeSyncLifecycleSnapshot: () => ({
    syncPhase: 'idle',
    warningMessages: [],
  }),
}))

vi.mock('@/hooks/useRailManualSyncMutations', () => ({
  useArkadeManualSyncMutation: () => ({ mutate: vi.fn(), isPending: false }),
}))

vi.mock('@/hooks/useUnilateralExitLifecycleSnapshot', () => ({
  useVtxoExitSnapshots: () => vtxoExitSnapshotsMock(),
}))

function setViewportWidth(width: number) {
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    writable: true,
    value: width,
  })
}

function sampleRow(
  overrides: Partial<ArkadeVtxoRowBase> & Pick<ArkadeVtxoRowBase, 'id'>,
): ArkadeVtxoRowBase {
  return {
    amountSats: 10_000,
    createdAt: 1_700_000_000,
    expiresAt: 1_800_000_000,
    classification: 'confirmed',
    isPreconfirmed: false,
    isRecoverable: false,
    isUnrolled: false,
    isSwept: false,
    isSpent: false,
    isUnilateralExitPrepared: false,
    ...overrides,
  }
}

describe('ArkadeVtxoViewerPage', () => {
  beforeEach(() => {
    walletStoreState.networkMode = 'mutinynet'
    vtxoExitSnapshotsMock.mockReturnValue({})
    vtxoListQueryMock.mockReturnValue({
      data: {
        rows: [
          sampleRow({ id: 'active:0' }),
          sampleRow({
            id: 'final:1',
            classification: 'finalized',
            isSpent: true,
          }),
        ],
        fromSnapshotSyncedAt: null,
      },
      isLoading: false,
    })
  })

  it('ArkadeVtxoViewerPage_shows_unilateral_exit_phase_from_child_snapshot', () => {
    vtxoExitSnapshotsMock.mockReturnValue({
      'active:0': {
        childId: 'vtxoExit:active:0',
        txid: 'active',
        vout: 0,
        phase: 'unrolled',
        machineState: 'unrolled',
      },
    })

    renderWithProviders(<ArkadeVtxoViewerPage />)

    expect(screen.getByTestId('arkade-vtxo-unilateral-exit-phase-active:0')).toHaveTextContent(
      'Emergency exit phase: waiting for timelock',
    )
  })

  it('ArkadeVtxoViewerPage_hide_finalized_default', () => {
    renderWithProviders(<ArkadeVtxoViewerPage />)

    expect(screen.getByTestId('arkade-vtxo-card-active:0')).toBeInTheDocument()
    expect(screen.queryByTestId('arkade-vtxo-card-final:1')).not.toBeInTheDocument()
  })

  it('shows finalized cards when hide finalized is turned off', () => {
    renderWithProviders(<ArkadeVtxoViewerPage />)

    fireEvent.click(screen.getByRole('button', { name: 'Show' }))

    expect(screen.getByTestId('arkade-vtxo-card-final:1')).toBeInTheDocument()
  })

  it('filters by classification chip', () => {
    vtxoListQueryMock.mockReturnValue({
      data: {
        rows: [
          sampleRow({ id: 'confirmed:0', classification: 'confirmed' }),
          sampleRow({ id: 'exiting:1', classification: 'exiting', isUnrolled: true }),
        ],
        fromSnapshotSyncedAt: null,
      },
      isLoading: false,
    })

    renderWithProviders(<ArkadeVtxoViewerPage />)

    fireEvent.click(screen.getByRole('button', { name: /Unilateral exit \(1\)/ }))

    expect(screen.getByTestId('arkade-vtxo-card-exiting:1')).toBeInTheDocument()
    expect(screen.queryByTestId('arkade-vtxo-card-confirmed:0')).not.toBeInTheDocument()
  })

  it('paginate_vtxos_page_boundary', () => {
    const rows = Array.from({ length: 20 }, (_, index) => sampleRow({ id: `row:${index}` }))
    vtxoListQueryMock.mockReturnValue({
      data: { rows, fromSnapshotSyncedAt: null },
      isLoading: false,
    })

    setViewportWidth(639)
    const smallScreen = renderWithProviders(<ArkadeVtxoViewerPage />)
    expect(screen.getByTestId('arkade-vtxo-card-row:5')).toBeInTheDocument()
    expect(screen.queryByTestId('arkade-vtxo-card-row:6')).not.toBeInTheDocument()
    smallScreen.unmount()

    setViewportWidth(640)
    const mediumScreen = renderWithProviders(<ArkadeVtxoViewerPage />)
    expect(screen.getByTestId('arkade-vtxo-card-row:11')).toBeInTheDocument()
    expect(screen.queryByTestId('arkade-vtxo-card-row:12')).not.toBeInTheDocument()
    mediumScreen.unmount()

    setViewportWidth(1024)
    renderWithProviders(<ArkadeVtxoViewerPage />)
    const firstCard = screen.getByTestId('arkade-vtxo-card-row:0')
    const controlsBeforeCards =
      screen.getByRole('button', { name: 'Next page' }).compareDocumentPosition(firstCard) &
      Node.DOCUMENT_POSITION_FOLLOWING
    expect(controlsBeforeCards).toBeTruthy()
    expect(
      screen.getByRole('button', { name: 'Next page' }).closest('[data-slot="design-pagination"]')
        ?.parentElement?.className,
    ).not.toContain('border-t')
    expect(screen.getByTestId('arkade-vtxo-card-row:17')).toBeInTheDocument()
    expect(screen.queryByTestId('arkade-vtxo-card-row:18')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Next page' }))

    expect(screen.getByTestId('arkade-vtxo-card-row:18')).toBeInTheDocument()
    expect(screen.queryByTestId('arkade-vtxo-card-row:0')).not.toBeInTheDocument()
  })

  it('titles the page Arkade VTXOs and explains classifications and flag tags', () => {
    renderWithProviders(<ArkadeVtxoViewerPage />)

    expect(screen.getByRole('heading', { name: 'Arkade VTXOs' })).toBeInTheDocument()
    const legend = screen.getByTestId('arkade-vtxo-legend')
    expect(legend).toHaveTextContent('The operator has not confirmed this coin in a round yet.')
    expect(legend).toHaveTextContent('Settled in a round and available off-chain.')
    expect(legend).toHaveTextContent(
      'Swept, or below the dust limit, so it can be settled back into the wallet now.',
    )
    expect(legend).toHaveTextContent(
      'Expired and still waiting for the operator to sweep it before it can be settled.',
    )
    expect(legend).toHaveTextContent(
      'Created by an operator signer that has expired, so it needs recovery.',
    )
    expect(legend).toHaveTextContent('Published on-chain and not spent yet.')
    expect(legend).toHaveTextContent(
      'Spent or swept, and not one of the earlier cases, so it is no longer an active coin.',
    )
    expect(legend.querySelector('.lucide-coins')).toHaveClass('size-6')
    expect(legend).toHaveTextContent('The round has not confirmed this coin yet.')
    expect(legend).toHaveTextContent('The operator can still settle this coin.')
    expect(legend).toHaveTextContent('An emergency exit has published this coin on-chain.')
    expect(legend).toHaveTextContent('The operator has swept this coin.')
    expect(legend).toHaveTextContent('This coin has been spent.')

    const legendBeforeBack =
      legend.compareDocumentPosition(screen.getByRole('link', { name: 'Back to management' })) &
      Node.DOCUMENT_POSITION_FOLLOWING
    expect(legendBeforeBack).toBeTruthy()
  })
})
