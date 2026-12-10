import { useEffect, useRef } from 'react'
import { Link } from '@tanstack/react-router'
import { Copy, Loader2, Wallet } from 'lucide-react'
import { toast } from 'sonner'
import { ArkadeIcon } from '@/components/icons/ArkadeIcon'
import { ArkadeSessionGate } from '@/components/arkade/ArkadeSessionGate'
import { ArkadeUnilateralExitInfomodeContent } from '@/components/arkade/infomode/ArkadeUnilateralExitInfomodeContent'
import { InfomodeWrapper } from '@/components/infomode/InfomodeWrapper'
import { PageHeader } from '@/components/PageHeader'
import { DesignBanner } from '@/components/design/DesignBanner'
import { DesignButton } from '@/components/design/DesignButton'
import { DesignCheckbox } from '@/components/design/DesignCheckbox'
import { DesignInput } from '@/components/design/DesignInput'
import { Label } from '@/components/ui/label'
import { BitcoinAmountDisplay } from '@/components/BitcoinAmountDisplay'
import { SendOnChainFeeSection } from '@/components/wallet/send/SendOnChainFeeSection'
import { formatSatPerVbTwoDecimals } from '@/lib/esplora/esplora-fee-estimates'
import { ARKADE_INFOMODE_IDS } from '@/lib/arkade/arkade-infomode'
import { isArkadeActiveForNetworkMode } from '@/lib/arkade/arkade-utils'
import {
  formatArkadeTxidToastSnippet,
  formatMissingBlocktimeCompletionWarning,
  formatMissingBlocktimeCompletionWarningLine,
  formatUnilateralExitCompleteWaitingBanner,
  isUnilateralExitCompletionNotReadyError,
  unilateralExitWaitingTimelockProgress,
} from '@/lib/arkade/arkade-exit-utils'
import { userFacingErrorMessage } from '@/lib/shared/utils'
import {
  includesArkadeVtxoOutpoint,
  type ArkadeUnilateralExitInProgressDto,
  type ArkadeVtxoExitPhase,
  type ArkadeVtxoOutpoint,
} from '@/workers/arkade-api'
import { useArkadeLoadLifecycleSnapshot } from '@/hooks/useArkadeLifecycleSnapshots'
import { useCompleteUnilateralExitFlow } from '@/hooks/useCompleteUnilateralExitFlow'
import { useTickingUnixSeconds } from '@/hooks/useTickingUnixSeconds'
import { useVtxoExitSnapshots } from '@/hooks/useUnilateralExitLifecycleSnapshot'
import {
  formatVtxoExitPhaseCopy,
  lookupVtxoExitChildPhase,
  resolveVtxoExitPhaseForCopy,
  vtxoExitPhaseCopyFromPhase,
  type VtxoExitPhaseCopyKind,
} from '@/lib/wallet/lifecycle/unilateral-exit/vtxo-exit-selectors'
import type { VtxoExitChildSnapshotMap } from '@/lib/wallet/lifecycle/unilateral-exit/vtxo-exit-machine-types'
import { selectCommittedNetworkMode, useWalletStore } from '@/stores/walletStore'
import {
  DesignCard,
  DesignCardContent,
  DesignCardDescription,
  DesignCardHeader,
  DesignCardTitle,
} from '@/components/design/DesignCard'


type CompleteUnilateralExitFlow = ReturnType<typeof useCompleteUnilateralExitFlow>

interface CompleteUnilateralExitContentProps {
  exitFlow: CompleteUnilateralExitFlow
}

function completeRowPhase(
  row: { txid: string; vout: number; phase?: ArkadeVtxoExitPhase },
  snapshots: VtxoExitChildSnapshotMap,
): ArkadeVtxoExitPhase | undefined {
  return resolveVtxoExitPhaseForCopy({
    childPhase: lookupVtxoExitChildPhase(snapshots, row.txid, row.vout),
    recordPhase: row.phase,
  })
}

function completeRowPhaseSuffix(
  row: { txid: string; vout: number; phase?: ArkadeVtxoExitPhase },
  snapshots: VtxoExitChildSnapshotMap,
): string {
  const copy = formatVtxoExitPhaseCopy(vtxoExitPhaseCopyFromPhase(completeRowPhase(row, snapshots)))
  return copy !== '' ? ` · ${copy}` : ''
}

async function copyClipboardText(
  text: string,
  successMessage: string,
  failureMessage: string,
): Promise<void> {
  if (text.trim().length === 0) return
  try {
    await navigator.clipboard.writeText(text)
    toast.success(successMessage)
  } catch {
    toast.error(failureMessage)
  }
}

function selectedRowsWaitingBanner(params: {
  selectedRows: ArkadeUnilateralExitInProgressDto[]
  snapshots: VtxoExitChildSnapshotMap
  timelockBlocks: number | undefined
  timelockSeconds: number | undefined
  nowUnixSeconds: number
  networkMode: ReturnType<typeof selectCommittedNetworkMode>
}): string | null {
  const waitingRows = params.selectedRows.filter((row) => !row.canComplete)
  if (waitingRows.length === 0) {
    return null
  }
  const waitingCopyKinds = new Set<VtxoExitPhaseCopyKind>()
  for (const row of waitingRows) {
    const copyKind = vtxoExitPhaseCopyFromPhase(completeRowPhase(row, params.snapshots))
    if (copyKind != null) {
      waitingCopyKinds.add(copyKind)
    }
  }
  const timelockProgress = unilateralExitWaitingTimelockProgress(waitingRows)
  return formatUnilateralExitCompleteWaitingBanner({
    waitingCopyKinds,
    timelock: {
      timelockBlocks: params.timelockBlocks,
      timelockSeconds: params.timelockSeconds,
    },
    waitingTxidSnippets: waitingRows.map((row) => formatArkadeTxidToastSnippet(row.txid)),
    csvReadyAtUnixSeconds: timelockProgress.csvReadyAtUnixSeconds,
    csvConfirmationsRemaining: timelockProgress.csvConfirmationsRemaining,
    nowUnixSeconds: params.nowUnixSeconds,
    networkMode: params.networkMode,
  })
}

function CompleteUnilateralExitInProgressList({
  rows,
  isLoading,
  selectedOutpoints,
  selectedTotalSats,
  snapshots,
  onToggleRow,
  onSelectAllReady,
}: {
  rows: ArkadeUnilateralExitInProgressDto[] | undefined
  isLoading: boolean
  selectedOutpoints: ArkadeVtxoOutpoint[]
  selectedTotalSats: number
  snapshots: VtxoExitChildSnapshotMap
  onToggleRow: (row: ArkadeUnilateralExitInProgressDto) => void
  onSelectAllReady: () => void
}) {
  const readyCount = (rows ?? []).filter((row) => row.canComplete).length
  let listBody
  if (isLoading) {
    listBody = (
      <DesignCardDescription className="flex items-center gap-2">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
        Loading exits in progress…
      </DesignCardDescription>
    )
  } else if (rows?.length === 0) {
    listBody = (
      <DesignCardDescription data-testid="arkade-unilateral-complete-empty">
        No unilateral exits in progress. Start an exit first, then return here after unroll.
      </DesignCardDescription>
    )
  } else {
    listBody = (
      <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <DesignCardDescription>
          {selectedOutpoints.length} selected ·{' '}
          <BitcoinAmountDisplay amountSats={selectedTotalSats} size="sm" />
        </DesignCardDescription>
        {readyCount > 0 && (
          <DesignButton
            type="button"
            appearance="secondary"
            data-testid="arkade-unilateral-select-all-ready"
            onClick={onSelectAllReady}
          >
            Select all ready ({readyCount})
          </DesignButton>
        )}
      </div>
      <ul className="max-h-96 space-y-2 overflow-y-auto">
        {rows?.map((row) => (
          <li key={row.id}>
            <label className="design-type-regular flex cursor-pointer items-start gap-2">
              <DesignCheckbox
                checked={includesArkadeVtxoOutpoint(selectedOutpoints, {
                  txid: row.txid,
                  vout: row.vout,
                })}
                onChange={() => onToggleRow(row)}
              />
              <span className="flex-1 break-all">
                <BitcoinAmountDisplay amountSats={row.amountSats} size="sm" />
                <span className="design-type-addresses block text-muted-foreground">
                  {row.txid}:{row.vout}
                </span>
                <DesignCardDescription
                  data-testid="arkade-unilateral-complete-row-phase"
                >
                  {row.virtualStatusState}
                  {completeRowPhaseSuffix(row, snapshots)}
                </DesignCardDescription>
              </span>
            </label>
          </li>
        ))}
      </ul>
      </>
    )
  }

  return (
    <DesignCard>
      <DesignCardHeader>
        <DesignCardTitle>VTXOs to exit</DesignCardTitle>
      </DesignCardHeader>
      <DesignCardContent className="gap-4">{listBody}</DesignCardContent>
    </DesignCard>
  )
}

function CompleteUnilateralExitFeeDetails({
  selectedOutpointCount,
  completionFeeRateUi,
  completionFeeQuery,
  isPending,
}: {
  selectedOutpointCount: number
  completionFeeRateUi: CompleteUnilateralExitFlow['completionFeeRateUi']
  completionFeeQuery: CompleteUnilateralExitFlow['completionFeeQuery']
  isPending: boolean
}) {
  if (selectedOutpointCount === 0) {
    return null
  }
  const completionFeeEstimate = completionFeeQuery.data
  const missingBlocktimeWarning =
    completionFeeEstimate?.missingBlocktimeInputs != null &&
    completionFeeEstimate.missingBlocktimeInputs.length > 0
      ? formatMissingBlocktimeCompletionWarning(completionFeeEstimate.missingBlocktimeInputs)
      : null

  return (
    <>
      <SendOnChainFeeSection
        feePresetSelection={completionFeeRateUi.feePresetSelection}
        presetSatPerVbByLabel={completionFeeRateUi.presetSatPerVbByLabel}
        feeEstimatesRefreshing={completionFeeRateUi.feeEstimatesRefreshing}
        customFeeRate={completionFeeRateUi.customFeeRate}
        useCustomFee={completionFeeRateUi.useCustomFee}
        isPending={isPending}
        onSelectPreset={completionFeeRateUi.handleSelectFeePreset}
        setCustomFeeRate={completionFeeRateUi.setCustomFeeRate}
        onSelectCustomMode={completionFeeRateUi.handleSelectCustomMode}
      />
      {completionFeeQuery.isLoading && (
        <DesignCardDescription className="flex items-center gap-2">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          Estimating completion fee…
        </DesignCardDescription>
      )}
      {completionFeeEstimate &&
        !isUnilateralExitCompletionNotReadyError(completionFeeEstimate.estimateError) && (
        <DesignCard data-testid="arkade-unilateral-completion-fee">
          <DesignCardHeader>
            <DesignCardTitle>Fee summary</DesignCardTitle>
          </DesignCardHeader>
          <DesignCardContent className="design-type-regular gap-1">
          <p>
            Selected total:{' '}
            <BitcoinAmountDisplay amountSats={completionFeeEstimate.selectedTotalSats} size="sm" />
          </p>
          <p>
            Estimated miner fee ({formatSatPerVbTwoDecimals(completionFeeEstimate.feeRateSatPerVb)}{' '}
            sat/vB):{' '}
            <BitcoinAmountDisplay amountSats={completionFeeEstimate.estimatedFeeSats} size="sm" />
          </p>
          <p>
            Estimated receive at destination:{' '}
            <BitcoinAmountDisplay
              amountSats={completionFeeEstimate.estimatedReceiveSats}
              size="sm"
            />
          </p>
          {completionFeeEstimate.estimateError && (
            <p className="text-amber-700 dark:text-amber-300">
              {completionFeeEstimate.estimateError}
            </p>
          )}
          </DesignCardContent>
        </DesignCard>
      )}
      {missingBlocktimeWarning != null && (
        <div
          className="design-type-regular rounded-md border border-amber-500/40 bg-amber-500/10 p-2 text-amber-800 dark:text-amber-200"
          data-testid="arkade-complete-blocktime-warning"
        >
          <p>{missingBlocktimeWarning.summary}</p>
          <ul className="mt-1 list-inside list-disc space-y-0.5">
            {missingBlocktimeWarning.lines.map((line) => (
              <li key={`${line.virtualTxid}:${line.onChainTxid}:${line.onChainVout}`}>
                {formatMissingBlocktimeCompletionWarningLine(line)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  )
}

export function CompleteUnilateralExitContent({ exitFlow }: CompleteUnilateralExitContentProps) {
  const {
    inProgressQuery,
    bumperInfoQuery,
    completionFeeQuery,
    completionFeeRateUi,
    completeExitMutation,
    selectedInProgressOutpoints,
    selectedInProgressRows,
    selectedInProgressTotalSats,
    allSelectedCanComplete,
    completeDestination,
    setCompleteDestination,
    toggleInProgressSelection,
    selectAllReadyInProgress,
    handleCompleteExit,
  } = exitFlow
  const networkMode = useWalletStore(selectCommittedNetworkMode)
  const vtxoExitSnapshots = useVtxoExitSnapshots()
  const timelockProgress = unilateralExitWaitingTimelockProgress(selectedInProgressRows)
  const countdownActive =
    timelockProgress.csvReadyAtUnixSeconds != null &&
    timelockProgress.csvReadyAtUnixSeconds > Math.floor(Date.now() / 1000)
  const nowUnixSeconds = useTickingUnixSeconds(countdownActive)
  const refreshedAfterReadyAt = useRef<number | null>(null)
  useEffect(() => {
    const readyAt = timelockProgress.csvReadyAtUnixSeconds
    if (readyAt == null || readyAt > nowUnixSeconds) {
      return
    }
    if (refreshedAfterReadyAt.current === readyAt) {
      return
    }
    refreshedAfterReadyAt.current = readyAt
    void inProgressQuery.refetch()
    void completionFeeQuery.refetch()
  }, [
    completionFeeQuery,
    inProgressQuery,
    nowUnixSeconds,
    timelockProgress.csvReadyAtUnixSeconds,
  ])
  const waitingBanner = allSelectedCanComplete
    ? null
    : selectedRowsWaitingBanner({
        selectedRows: selectedInProgressRows,
        snapshots: vtxoExitSnapshots,
        timelockBlocks: bumperInfoQuery.data?.unilateralExitTimelockBlocks,
        timelockSeconds: bumperInfoQuery.data?.unilateralExitTimelockSeconds,
        nowUnixSeconds,
        networkMode,
      })

  return (
    <div className="space-y-4">
      <DesignCardDescription>
        <InfomodeWrapper
          infoId={ARKADE_INFOMODE_IDS.unilateralExit}
          infoComponent={ArkadeUnilateralExitInfomodeContent}
          as="span"
        >
          Select unrolled VTXOs to sweep on-chain in one transaction after the CSV timelock. Miner
          fees are deducted from the selected VTXO proceeds.
        </InfomodeWrapper>
      </DesignCardDescription>

      <CompleteUnilateralExitInProgressList
        rows={inProgressQuery.data}
        isLoading={inProgressQuery.isLoading}
        selectedOutpoints={selectedInProgressOutpoints}
        selectedTotalSats={selectedInProgressTotalSats}
        snapshots={vtxoExitSnapshots}
        onToggleRow={toggleInProgressSelection}
        onSelectAllReady={selectAllReadyInProgress}
      />

      {waitingBanner != null && (
        <DesignBanner
          role="status"
          status="warning"
          data-testid="arkade-unilateral-complete-waiting"
          title="Waiting to complete"
          description={waitingBanner}
        />
      )}

      <div className="space-y-2">
        <Label htmlFor="arkade-complete-batch-destination">Destination address</Label>
        <div className="flex items-center gap-2">
          <DesignInput
            id="arkade-complete-batch-destination"
            className="design-type-addresses"
            leadingIcon={Wallet}
            value={completeDestination}
            onChange={(event) => setCompleteDestination(event.target.value)}
            autoComplete="off"
          />
          <DesignButton
            type="button"
            appearance="secondary"
            data-testid="arkade-complete-destination-copy"
            aria-label="Copy destination address"
            disabled={completeDestination.trim().length === 0}
            onClick={() =>
              void copyClipboardText(
                completeDestination,
                'Destination address copied',
                'Failed to copy destination address',
              )
            }
            icon={<Copy aria-hidden />}
          />
        </div>
      </div>

      <CompleteUnilateralExitFeeDetails
        selectedOutpointCount={selectedInProgressOutpoints.length}
        completionFeeRateUi={completionFeeRateUi}
        completionFeeQuery={completionFeeQuery}
        isPending={completeExitMutation.isPending}
      />

      {completeExitMutation.isError && (
        <p className="design-type-regular text-[var(--design-status-error-foreground)]" data-testid="arkade-complete-error">
          Complete exit failed:{' '}
          {userFacingErrorMessage(completeExitMutation.error) || 'Unknown error'}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <DesignButton type="button" appearance="secondary" asChild>
          <Link to="/wallet/management">Back to Management</Link>
        </DesignButton>
        <DesignButton
          type="button"
          disabled={
            completeExitMutation.isPending ||
            !allSelectedCanComplete ||
            completeDestination.trim().length === 0
          }
          onClick={handleCompleteExit}
        >
          {completeExitMutation.isPending ? 'Completing…' : 'Complete exit'}
        </DesignButton>
      </div>
    </div>
  )
}

function CompleteUnilateralExitReady() {
  const exitFlow = useCompleteUnilateralExitFlow()

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Complete unilateral exit" icon={ArkadeIcon} />
      <CompleteUnilateralExitContent exitFlow={exitFlow} />
    </div>
  )
}

export function CompleteUnilateralExitPage() {
  const networkMode = useWalletStore(selectCommittedNetworkMode)
  const arkadeLoadSnapshot = useArkadeLoadLifecycleSnapshot()

  if (!isArkadeActiveForNetworkMode(networkMode)) {
    return (
      <div className="space-y-4">
        <PageHeader title="Complete unilateral exit" icon={ArkadeIcon} />
        <DesignCardDescription>Arkade is not enabled for this network.</DesignCardDescription>
        <DesignButton type="button" appearance="secondary" asChild>
          <Link to="/wallet/management">Back to Management</Link>
        </DesignButton>
      </div>
    )
  }

  return (
    <ArkadeSessionGate
      loadPhase={arkadeLoadSnapshot.loadPhase}
      errorMessage={arkadeLoadSnapshot.errorMessage}
      networkMode={arkadeLoadSnapshot.networkMode}
    >
      <CompleteUnilateralExitReady />
    </ArkadeSessionGate>
  )
}
