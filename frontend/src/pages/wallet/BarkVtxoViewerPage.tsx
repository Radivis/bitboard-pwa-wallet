import { useEffect, useMemo, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { Loader2, Search } from 'lucide-react'
import { format } from 'date-fns'
import { barkSessionBlockingScreen } from '@/components/bark/bark-session-blocking-screen'
import { BarkRailUnavailable } from '@/components/bark/BarkRailUnavailable'
import { BarkVtxoCard } from '@/components/bark/BarkVtxoCard'
import { BarkVtxoLegend } from '@/components/bark/BarkVtxoLegend'
import { BarkVtxoStateIcon } from '@/components/bark/BarkVtxoStateIcon'
import { CardPagination } from '@/components/CardPagination'
import { DesignButton } from '@/components/design/DesignButton'
import { DesignCard, DesignCardContent, DesignCardDescription } from '@/components/design/DesignCard'
import { DesignInput } from '@/components/design/DesignInput'
import { DesignOptionMenu, type DesignOptionMenuOption } from '@/components/design/DesignOptionMenu'
import { DesignSwitch, type DesignSwitchOption } from '@/components/design/DesignSwitch'
import { PageHeader } from '@/components/PageHeader'
import { Label } from '@/components/ui/label'
import { RailSyncErrorBanner } from '@/components/wallet/RailSyncErrorBanner'
import { useBarkLoadLifecycleSnapshot } from '@/hooks/useBarkLoadLifecycleSnapshot'
import { useVtxoCardPageSize } from '@/hooks/useVtxoCardPageSize'
import { useBarkSyncLifecycleSnapshot } from '@/hooks/useBarkSyncLifecycleSnapshot'
import { useBarkEmergencyExitQuery } from '@/hooks/useBarkEmergencyExitQuery'
import { useBarkExitTopologyQuery } from '@/hooks/useBarkExitTopologyQuery'
import { useBarkHistoryQuery } from '@/hooks/useBarkHistoryQuery'
import { useBarkPendingActionsQuery } from '@/hooks/useBarkPendingActionsQuery'
import { useBarkVtxoListQuery } from '@/hooks/useBarkVtxoListQuery'
import { useBarkManualSyncMutation } from '@/hooks/useRailManualSyncMutations'
import {
  EMPTY_BARK_VTXO_ROWS,
  barkVtxoListPresentation,
  countBarkVtxoStates,
  filterBarkVtxoRows,
  getBarkVtxoStateLabel,
  paginateBarkVtxoRows,
  sortBarkVtxoRows,
  type BarkVtxoListPresentation,
  type BarkVtxoSortKey,
} from '@/lib/bark/bark-vtxo-viewer-display'
import {
  barkEmergencyExitScopeFor,
  barkEmergencyExitUnfundedParentTxidsFor,
} from '@/lib/bark/bark-emergency-exit-funding-status'
import { useBarkExitChainNoticeStore } from '@/lib/bark/bark-exit-seizure-notice'
import { type BarkExitNodeSweepVtxoItem } from '@/lib/bark/bark-exit-seizure'
import {
  barkVtxoIdsKeptWhenFinished,
  formatBarkVtxoEmergencyExitPhaseLine,
  formatBarkVtxoExitPhaseTitle,
  resolveBarkVtxoExitPhase,
} from '@/lib/bark/bark-vtxo-exit-phase'
import { errorMessage } from '@/lib/shared/utils'
import { isBarkNetworkMode } from '@/lib/bark/bark-utils'
import { useBarkEmergencyExitFundingStore } from '@/stores/barkEmergencyExitFundingStore'
import { useFeatureStore } from '@/stores/featureStore'
import { selectCommittedNetworkMode, useWalletStore } from '@/stores/walletStore'
import {
  BARK_VTXO_STATES,
  type BarkEmergencyExitRow,
  type BarkExitGraphNode,
  type BarkMovementRow,
  type BarkPendingAction,
  type BarkVtxoList,
  type BarkVtxoRow,
  type BarkVtxoState,
} from '@/workers/bark-api'

const BARK_VTXO_FINISHED_VISIBILITY_OPTIONS = [
  { value: 'hide', label: 'Hide' },
  { value: 'show', label: 'Show' },
] as const

type BarkVtxoFinishedVisibility = (typeof BARK_VTXO_FINISHED_VISIBILITY_OPTIONS)[number]['value']

const BARK_VTXO_STATE_FILTER_ALL = 'all'

type BarkVtxoStateFilterValue = typeof BARK_VTXO_STATE_FILTER_ALL | BarkVtxoState

const BARK_VTXO_SORT_OPTIONS: readonly DesignOptionMenuOption<BarkVtxoSortKey>[] = [
  { value: 'expiry_asc', label: 'Expiry (soonest)' },
  { value: 'expiry_desc', label: 'Expiry (latest)' },
  { value: 'amount_desc', label: 'Amount (high to low)' },
  { value: 'amount_asc', label: 'Amount (low to high)' },
  { value: 'created_desc', label: 'Created (newest)' },
  { value: 'created_asc', label: 'Created (oldest)' },
]

const EMPTY_BARK_EMERGENCY_EXIT_ROWS: BarkEmergencyExitRow[] = []
const EMPTY_SWEEP_ITEMS: readonly BarkExitNodeSweepVtxoItem[] = []

export function BarkVtxoViewerPage() {
  const networkMode = useWalletStore(selectCommittedNetworkMode)
  const activeWalletId = useWalletStore((walletState) => walletState.activeWalletId)
  const isBarkEnabled = useFeatureStore((featureState) => featureState.isBarkEnabled)
  const loadSnapshot = useBarkLoadLifecycleSnapshot()
  const syncSnapshot = useBarkSyncLifecycleSnapshot()
  const barkManualSync = useBarkManualSyncMutation()
  const vtxoListQuery = useBarkVtxoListQuery()
  const pendingActionsQuery = useBarkPendingActionsQuery()
  const historyQuery = useBarkHistoryQuery()
  const pendingActions = pendingActionsQuery.data ?? []
  const movements = historyQuery.data ?? []
  const vtxoList: BarkVtxoList | undefined = vtxoListQuery.data
  const vtxoRows = vtxoList?.rows ?? EMPTY_BARK_VTXO_ROWS
  const exitRows = useBarkEmergencyExitQuery().data ?? EMPTY_BARK_EMERGENCY_EXIT_ROWS
  const processingVtxoIds = useMemo(
    () => exitRows.filter((row) => row.state === 'processing').map((row) => row.vtxoId),
    [exitRows],
  )
  const topologyQuery = useBarkExitTopologyQuery(processingVtxoIds)
  const unfundedParents = useBarkEmergencyExitFundingStore(
    (fundingState) => fundingState.unfundedParents,
  )
  const unfundedParentTxids = barkEmergencyExitUnfundedParentTxidsFor(
    unfundedParents,
    barkEmergencyExitScopeFor(activeWalletId, networkMode),
  )
  const exitChainNotice = useBarkExitChainNoticeStore((noticeState) => noticeState.notice)
  const shownExitChainNotice =
    exitChainNotice != null &&
    exitChainNotice.walletId === activeWalletId &&
    exitChainNotice.networkMode === networkMode
      ? exitChainNotice
      : null
  const graphNodes = topologyQuery.data == null ? null : topologyQuery.data.nodes

  const [searchQuery, setSearchQuery] = useState('')
  const [stateFilter, setStateFilter] = useState<BarkVtxoState | null>(null)
  const [hideFinished, setHideFinished] = useState(true)
  const [sortKey, setSortKey] = useState<BarkVtxoSortKey>('expiry_asc')
  const [pageIndex, setPageIndex] = useState(0)
  const pageSize = useVtxoCardPageSize()

  useEffect(() => {
    setPageIndex(0)
  }, [searchQuery, stateFilter, hideFinished, sortKey, pageSize])

  if (!isBarkEnabled || !isBarkNetworkMode(networkMode)) {
    return (
      <BarkRailUnavailable
        title="Bark VTXOs"
        message="Bark VTXOs are available on Signet and Mainnet when Bark is enabled."
        backTo="/wallet/management"
        backLabel="Back to management"
      />
    )
  }

  const sessionBlockingScreen = barkSessionBlockingScreen(
    loadSnapshot.loadPhase,
    loadSnapshot.errorMessage,
  )
  if (sessionBlockingScreen) {
    return sessionBlockingScreen
  }

  const isSyncing = syncSnapshot.syncPhase === 'syncing' || barkManualSync.isPending
  const syncedAtLabel = formatBarkSyncedAt(syncSnapshot.lastSuccessfulSyncAt)
  const listPresentation = barkVtxoListPresentation({
    syncPhase: syncSnapshot.syncPhase,
    hasData: vtxoListQuery.data != null,
    isLoading: vtxoListQuery.isLoading,
    isError: vtxoListQuery.isError,
  })

  return (
    <div className="space-y-6">
      <PageHeader title="Bark VTXOs" />
      {syncedAtLabel != null ? (
        <DesignCardDescription data-testid="bark-vtxo-synced-at">
          Synced {syncedAtLabel}
        </DesignCardDescription>
      ) : null}

      <RailSyncErrorBanner
        rail="bark"
        syncPhase={syncSnapshot.syncPhase}
        loadPhase={loadSnapshot.loadPhase}
        errorMessage={syncSnapshot.errorMessage}
        onRetry={() => barkManualSync.mutate()}
        isRetrying={isSyncing}
      />

      <BarkVtxoInventory
        rows={vtxoRows}
        tipHeight={vtxoList?.tipHeight ?? null}
        networkMode={networkMode}
        presentation={listPresentation}
        errorMessage={vtxoListQuery.isError ? errorMessage(vtxoListQuery.error) : null}
        searchQuery={searchQuery}
        onSearchQueryChange={setSearchQuery}
        stateFilter={stateFilter}
        onStateFilterChange={setStateFilter}
        hideFinished={hideFinished}
        onHideFinishedChange={setHideFinished}
        sortKey={sortKey}
        onSortKeyChange={setSortKey}
        pageIndex={pageIndex}
        onPageIndexChange={setPageIndex}
        pageSize={pageSize}
        pendingActions={pendingActions}
        movements={movements}
        exitRows={exitRows}
        graphNodes={graphNodes}
        unfundedParentTxids={unfundedParentTxids}
        exitNodeSweepVtxoItems={shownExitChainNotice?.exitNodeSweepVtxoItems ?? []}
      />

      <BarkVtxoLegend />

      <DesignButton type="button" appearance="secondary" asChild>
        <Link to="/wallet/management">Back to management</Link>
      </DesignButton>
    </div>
  )
}

interface BarkVtxoInventoryProps {
  rows: BarkVtxoRow[]
  tipHeight: number | null
  networkMode: 'signet' | 'mainnet' | 'regtest'
  presentation: BarkVtxoListPresentation
  errorMessage: string | null
  searchQuery: string
  onSearchQueryChange: (value: string) => void
  stateFilter: BarkVtxoState | null
  onStateFilterChange: (state: BarkVtxoState | null) => void
  hideFinished: boolean
  onHideFinishedChange: (hideFinished: boolean) => void
  sortKey: BarkVtxoSortKey
  onSortKeyChange: (sortKey: BarkVtxoSortKey) => void
  pageIndex: number
  onPageIndexChange: (pageIndex: number) => void
  pageSize: number
  pendingActions: readonly BarkPendingAction[]
  movements: readonly BarkMovementRow[]
  exitRows: readonly BarkEmergencyExitRow[]
  graphNodes: readonly BarkExitGraphNode[] | null
  unfundedParentTxids: readonly string[]
  exitNodeSweepVtxoItems: readonly BarkExitNodeSweepVtxoItem[]
}

function BarkVtxoInventory({
  rows,
  tipHeight,
  networkMode,
  presentation,
  errorMessage,
  searchQuery,
  onSearchQueryChange,
  stateFilter,
  onStateFilterChange,
  hideFinished,
  onHideFinishedChange,
  sortKey,
  onSortKeyChange,
  pageIndex,
  onPageIndexChange,
  pageSize,
  pendingActions,
  movements,
  exitRows,
  graphNodes,
  unfundedParentTxids,
  exitNodeSweepVtxoItems,
}: BarkVtxoInventoryProps) {
  const stateCounts = useMemo(() => countBarkVtxoStates(rows), [rows])
  const exitRowByVtxoId = useMemo(
    () => new Map(exitRows.map((row) => [row.vtxoId, row])),
    [exitRows],
  )
  const unfundedParentTxidSet = useMemo(
    () => new Set(unfundedParentTxids),
    [unfundedParentTxids],
  )
  const sweepItemsByVtxoId = useMemo(
    () => sweepItemsGroupedByVtxoId(exitNodeSweepVtxoItems),
    [exitNodeSweepVtxoItems],
  )
  const keepWhenFinishedIds = useMemo(
    () =>
      barkVtxoIdsKeptWhenFinished({
        exitRows,
        exitNodeSweepVtxoItems,
      }),
    [exitNodeSweepVtxoItems, exitRows],
  )
  const filteredRows = useMemo(
    () =>
      sortBarkVtxoRows(
        filterBarkVtxoRows(rows, {
          searchQuery,
          stateFilter,
          hideFinished,
          keepWhenFinishedIds,
        }),
        sortKey,
      ),
    [hideFinished, keepWhenFinishedIds, rows, searchQuery, sortKey, stateFilter],
  )
  const pageRows = paginateBarkVtxoRows(filteredRows, pageIndex, pageSize)
  const stateFilterValue: BarkVtxoStateFilterValue = stateFilter ?? BARK_VTXO_STATE_FILTER_ALL
  const stateFilterOptions = useMemo(
    (): readonly DesignSwitchOption<BarkVtxoStateFilterValue>[] => [
      { value: BARK_VTXO_STATE_FILTER_ALL, label: `All (${rows.length})` },
      ...BARK_VTXO_STATES.map((state) => ({
        value: state,
        label: `${getBarkVtxoStateLabel(state)} (${stateCounts[state]})`,
        icon: <BarkVtxoStateIcon state={state} />,
        showLabel: true,
      })),
    ],
    [rows.length, stateCounts],
  )

  return (
    <>
      <DesignCard>
        <DesignCardContent className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="bark-vtxo-search">Search</Label>
              <DesignInput
                id="bark-vtxo-search"
                leadingIcon={Search}
                value={searchQuery}
                onChange={(event) => onSearchQueryChange(event.target.value)}
                placeholder="VTXO id or sats amount"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="bark-vtxo-sort">Sort</Label>
              <DesignOptionMenu
                id="bark-vtxo-sort"
                className="w-full"
                ariaLabel="Sort"
                value={sortKey}
                options={BARK_VTXO_SORT_OPTIONS}
                onValueChange={onSortKeyChange}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <DesignSwitch
              aria-label="Spent and exited"
              value={hideFinished ? 'hide' : 'show'}
              onValueChange={(value: BarkVtxoFinishedVisibility) =>
                onHideFinishedChange(value === 'hide')
              }
              options={BARK_VTXO_FINISHED_VISIBILITY_OPTIONS}
            />
            <span className="design-type-regular text-[var(--design-text-regular)]">
              spent and exited
            </span>
          </div>

          <DesignSwitch
            aria-label="VTXO type"
            wrap
            value={stateFilterValue}
            onValueChange={(value) =>
              onStateFilterChange(value === BARK_VTXO_STATE_FILTER_ALL ? null : value)
            }
            options={stateFilterOptions}
          />
        </DesignCardContent>
      </DesignCard>

      {presentation === 'waiting-for-sync' ? (
        <DesignCardDescription data-testid="bark-vtxo-waiting-for-sync">
          The VTXO list loads when Bark sync finishes.
        </DesignCardDescription>
      ) : presentation === 'loading' ? (
        <DesignCardDescription className="flex items-center gap-2">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          Loading VTXOs…
        </DesignCardDescription>
      ) : presentation === 'error' ? (
        <p className="design-type-regular text-[var(--design-status-error-foreground)]" data-testid="bark-vtxo-list-error">
          Couldn&apos;t load Bark VTXOs. {errorMessage}
        </p>
      ) : rows.length === 0 ? (
        <DesignCardDescription>No VTXOs in this wallet yet.</DesignCardDescription>
      ) : filteredRows.length === 0 ? (
        <DesignCardDescription>No VTXOs match the current filters.</DesignCardDescription>
      ) : (
        <CardPagination
          pageSize={pageSize}
          totalCount={filteredRows.length}
          pageIndex={pageIndex}
          onPageChange={onPageIndexChange}
          ariaLabel="VTXO page"
          controlsPlacement="top"
        >
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {pageRows.map((row) => (
              <BarkVtxoCard
                key={row.id}
                row={row}
                tipHeight={tipHeight}
                networkMode={networkMode}
                pendingActions={pendingActions}
                movements={movements}
                {...barkVtxoExitPhaseProps({
                  row,
                  exitRow: exitRowByVtxoId.get(row.id) ?? null,
                  graphNodes,
                  unfundedParentTxids: unfundedParentTxidSet,
                  sweepItems: sweepItemsByVtxoId.get(row.id) ?? EMPTY_SWEEP_ITEMS,
                  networkMode,
                })}
              />
            ))}
          </div>
        </CardPagination>
      )}
    </>
  )
}

function formatBarkSyncedAt(isoTimestamp: string | null): string | null {
  if (isoTimestamp == null) return null
  const syncedAt = new Date(isoTimestamp)
  if (Number.isNaN(syncedAt.getTime())) return null
  return format(syncedAt, 'yyyy-MM-dd HH:mm')
}

function sweepItemsGroupedByVtxoId(
  items: readonly BarkExitNodeSweepVtxoItem[],
): Map<string, BarkExitNodeSweepVtxoItem[]> {
  const grouped = new Map<string, BarkExitNodeSweepVtxoItem[]>()
  for (const item of items) {
    const sweepItems = grouped.get(item.vtxoId) ?? []
    sweepItems.push(item)
    grouped.set(item.vtxoId, sweepItems)
  }
  return grouped
}

function barkVtxoExitPhaseProps(params: {
  row: BarkVtxoRow
  exitRow: BarkEmergencyExitRow | null
  graphNodes: readonly BarkExitGraphNode[] | null
  unfundedParentTxids: ReadonlySet<string>
  sweepItems: readonly BarkExitNodeSweepVtxoItem[]
  networkMode: 'signet' | 'mainnet' | 'regtest'
}): { emergencyExitPhaseLine: string | null; emergencyExitPhaseTitle: string | null } {
  const phase = resolveBarkVtxoExitPhase({
    vtxoState: params.row.state,
    exitRow: params.exitRow,
    graphNodes: params.graphNodes,
    unfundedParentTxids: params.unfundedParentTxids,
    sweepItems: params.sweepItems,
  })
  return {
    emergencyExitPhaseLine: formatBarkVtxoEmergencyExitPhaseLine(phase, params.networkMode),
    emergencyExitPhaseTitle: formatBarkVtxoExitPhaseTitle(phase),
  }
}
