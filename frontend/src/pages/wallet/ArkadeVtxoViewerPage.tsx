import { useEffect, useMemo, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { Loader2, Search } from 'lucide-react'
import { format } from 'date-fns'
import { ArkadeIcon } from '@/components/icons/ArkadeIcon'
import { arkadeSessionBlockingScreen } from '@/components/arkade/arkade-session-blocking-screen'
import { ArkadeVtxoCard } from '@/components/arkade/ArkadeVtxoCard'
import { ArkadeVtxoClassificationIcon } from '@/components/arkade/ArkadeVtxoClassificationIcon'
import { ArkadeVtxoLegend } from '@/components/arkade/ArkadeVtxoLegend'
import { CardPagination } from '@/components/CardPagination'
import { PageHeader } from '@/components/PageHeader'
import { DesignButton } from '@/components/design/DesignButton'
import { DesignCard, DesignCardContent, DesignCardDescription } from '@/components/design/DesignCard'
import { DesignInput } from '@/components/design/DesignInput'
import { DesignOptionMenu, type DesignOptionMenuOption } from '@/components/design/DesignOptionMenu'
import { DesignSwitch, type DesignSwitchOption } from '@/components/design/DesignSwitch'
import { Label } from '@/components/ui/label'
import { RailSyncWarningBanner } from '@/components/wallet/RailSyncWarningBanner'
import {
  useArkadeLoadLifecycleSnapshot,
  useArkadeRailSnapshot,
  useArkadeSyncLifecycleSnapshot,
} from '@/hooks/useArkadeLifecycleSnapshots'
import { useArkadeManualSyncMutation } from '@/hooks/useRailManualSyncMutations'
import { useArkadeVtxoListQuery } from '@/hooks/useArkadeQueries'
import { useVtxoExitSnapshots } from '@/hooks/useUnilateralExitLifecycleSnapshot'
import { useVtxoCardPageSize } from '@/hooks/useVtxoCardPageSize'
import {
  ARKADE_VTXO_CLASSIFICATIONS,
  EMPTY_ARKADE_VTXO_ROWS,
  countArkadeVtxoClassifications,
  filterArkadeVtxoRows,
  getArkadeVtxoClassificationLabel,
  paginateArkadeVtxoRows,
  sortArkadeVtxoRows,
  type ArkadeVtxoSortKey,
} from '@/lib/arkade/arkade-vtxo-viewer-display'
import { isArkadeActiveForNetworkMode } from '@/lib/arkade/arkade-utils'
import type { ArkadeVtxoClassification } from '@/workers/arkade-api'
import { selectCommittedNetworkMode, useWalletStore } from '@/stores/walletStore'

const ARKADE_VTXO_FINALIZED_VISIBILITY_OPTIONS = [
  { value: 'hide', label: 'Hide' },
  { value: 'show', label: 'Show' },
] as const

type ArkadeVtxoFinalizedVisibility = (typeof ARKADE_VTXO_FINALIZED_VISIBILITY_OPTIONS)[number]['value']

const ARKADE_VTXO_CLASSIFICATION_FILTER_ALL = 'all'

type ArkadeVtxoClassificationFilterValue =
  | typeof ARKADE_VTXO_CLASSIFICATION_FILTER_ALL
  | ArkadeVtxoClassification

const ARKADE_VTXO_SORT_OPTIONS: readonly DesignOptionMenuOption<ArkadeVtxoSortKey>[] = [
  { value: 'expiry_asc', label: 'Expiry (soonest)' },
  { value: 'expiry_desc', label: 'Expiry (latest)' },
  { value: 'amount_desc', label: 'Amount (high to low)' },
  { value: 'amount_asc', label: 'Amount (low to high)' },
  { value: 'created_desc', label: 'Created (newest)' },
  { value: 'created_asc', label: 'Created (oldest)' },
]


export function ArkadeVtxoViewerPage() {
  const networkMode = useWalletStore(selectCommittedNetworkMode)
  const vtxoListQuery = useArkadeVtxoListQuery()
  const vtxoExitSnapshots = useVtxoExitSnapshots()
  const arkadeRail = useArkadeRailSnapshot()
  const arkadeLoadSnapshot = useArkadeLoadLifecycleSnapshot()
  const arkadeSyncSnapshot = useArkadeSyncLifecycleSnapshot()
  const arkadeManualSync = useArkadeManualSyncMutation()

  const [searchQuery, setSearchQuery] = useState('')
  const [classificationFilter, setClassificationFilter] =
    useState<ArkadeVtxoClassification | null>(null)
  const [hideFinalized, setHideFinalized] = useState(true)
  const [sortKey, setSortKey] = useState<ArkadeVtxoSortKey>('expiry_asc')
  const [pageIndex, setPageIndex] = useState(0)
  const pageSize = useVtxoCardPageSize()

  useEffect(() => {
    setPageIndex(0)
  }, [searchQuery, classificationFilter, hideFinalized, sortKey, pageSize])

  const allRows = vtxoListQuery.data?.rows ?? EMPTY_ARKADE_VTXO_ROWS
  const classificationCounts = useMemo(
    () => countArkadeVtxoClassifications(allRows),
    [allRows],
  )

  const filteredRows = useMemo(
    () =>
      sortArkadeVtxoRows(
        filterArkadeVtxoRows(allRows, {
          searchQuery,
          classificationFilter,
          hideFinalized,
        }),
        sortKey,
      ),
    [allRows, classificationFilter, hideFinalized, searchQuery, sortKey],
  )

  const pageRows = paginateArkadeVtxoRows(filteredRows, pageIndex, pageSize)
  const classificationFilterValue: ArkadeVtxoClassificationFilterValue =
    classificationFilter ?? ARKADE_VTXO_CLASSIFICATION_FILTER_ALL
  const classificationFilterOptions = useMemo(
    (): readonly DesignSwitchOption<ArkadeVtxoClassificationFilterValue>[] => [
      {
        value: ARKADE_VTXO_CLASSIFICATION_FILTER_ALL,
        label: `All (${allRows.length})`,
      },
      ...ARKADE_VTXO_CLASSIFICATIONS.map((classification) => ({
        value: classification,
        label: `${getArkadeVtxoClassificationLabel(classification)} (${classificationCounts[classification]})`,
        icon: <ArkadeVtxoClassificationIcon classification={classification} />,
        showLabel: true,
      })),
    ],
    [allRows.length, classificationCounts],
  )

  if (!isArkadeActiveForNetworkMode(networkMode)) {
    return (
      <div className="space-y-4">
        <PageHeader title="Arkade VTXOs" icon={ArkadeIcon} />
        <DesignCardDescription>Arkade is not enabled for this network.</DesignCardDescription>
        <DesignButton type="button" appearance="secondary" asChild>
          <Link to="/wallet">Back</Link>
        </DesignButton>
      </div>
    )
  }

  const sessionBlockingScreen = arkadeSessionBlockingScreen(
    arkadeLoadSnapshot.loadPhase,
    arkadeLoadSnapshot.errorMessage,
    false,
    arkadeLoadSnapshot.networkMode,
  )
  if (sessionBlockingScreen) {
    return sessionBlockingScreen
  }

  const fromSnapshotSyncedAt = vtxoListQuery.data?.fromSnapshotSyncedAt ?? null

  return (
    <div className="space-y-6">
      <PageHeader title="Arkade VTXOs" icon={ArkadeIcon} />
      {fromSnapshotSyncedAt != null && fromSnapshotSyncedAt > 0 ? (
        <DesignCardDescription>
          From snapshot synced{' '}
          {format(new Date(fromSnapshotSyncedAt * 1000), 'yyyy-MM-dd HH:mm')}
        </DesignCardDescription>
      ) : null}

      <RailSyncWarningBanner
        rail="arkade"
        syncPhase={arkadeSyncSnapshot.syncPhase}
        loadPhase={arkadeLoadSnapshot.loadPhase}
        warningMessages={arkadeSyncSnapshot.warningMessages}
        onRetry={() => arkadeManualSync.mutate()}
        isRetrying={arkadeRail.syncPhase === 'syncing' || arkadeManualSync.isPending}
      />

      <DesignCard>
        <DesignCardContent className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="arkade-vtxo-search">Search</Label>
              <DesignInput
                id="arkade-vtxo-search"
                leadingIcon={Search}
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="VTXO id or sats amount"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="arkade-vtxo-sort">Sort</Label>
              <DesignOptionMenu
                id="arkade-vtxo-sort"
                className="w-full"
                ariaLabel="Sort"
                value={sortKey}
                options={ARKADE_VTXO_SORT_OPTIONS}
                onValueChange={setSortKey}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <DesignSwitch
              aria-label="Finalized"
              value={hideFinalized ? 'hide' : 'show'}
              onValueChange={(value: ArkadeVtxoFinalizedVisibility) =>
                setHideFinalized(value === 'hide')
              }
              options={ARKADE_VTXO_FINALIZED_VISIBILITY_OPTIONS}
            />
            <span className="design-type-regular text-[var(--design-text-regular)]">finalized</span>
          </div>

          <DesignSwitch
            aria-label="VTXO type"
            wrap
            value={classificationFilterValue}
            onValueChange={(value) =>
              setClassificationFilter(
                value === ARKADE_VTXO_CLASSIFICATION_FILTER_ALL ? null : value,
              )
            }
            options={classificationFilterOptions}
          />
        </DesignCardContent>
      </DesignCard>

      {vtxoListQuery.isLoading ? (
        <DesignCardDescription className="flex items-center gap-2">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          Loading VTXOs…
        </DesignCardDescription>
      ) : allRows.length === 0 ? (
        <DesignCardDescription>No VTXOs in this wallet yet.</DesignCardDescription>
      ) : filteredRows.length === 0 ? (
        <DesignCardDescription>No VTXOs match the current filters.</DesignCardDescription>
      ) : (
        <CardPagination
          pageSize={pageSize}
          totalCount={filteredRows.length}
          pageIndex={pageIndex}
          onPageChange={setPageIndex}
          ariaLabel="VTXO page"
          controlsPlacement="top"
        >
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {pageRows.map((row) => (
              <ArkadeVtxoCard
                key={row.id}
                row={row}
                unilateralExitPhase={vtxoExitSnapshots[row.id]?.phase}
              />
            ))}
          </div>
        </CardPagination>
      )}

      <ArkadeVtxoLegend />

      <DesignButton type="button" appearance="secondary" asChild>
        <Link to="/wallet/management">Back to management</Link>
      </DesignButton>
    </div>
  )
}
