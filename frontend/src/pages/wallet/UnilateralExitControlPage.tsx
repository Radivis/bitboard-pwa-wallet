import { useMemo, useState } from 'react'
import { Link, useRouterState } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { ArkadeIcon } from '@/components/icons/ArkadeIcon'
import { arkadeSessionBlockingScreen } from '@/components/arkade/arkade-session-blocking-screen'
import { ArkadeBumperWalletInfomodeContent } from '@/components/arkade/infomode/ArkadeBumperWalletInfomodeContent'
import { ArkadeUnilateralExitInfomodeContent } from '@/components/arkade/infomode/ArkadeUnilateralExitInfomodeContent'
import { InfomodeWrapper } from '@/components/infomode/InfomodeWrapper'
import { PageHeader } from '@/components/PageHeader'
import { DesignButton } from '@/components/design/DesignButton'
import { DesignDestructiveButton } from '@/components/design/DesignDestructiveButton'
import { BitcoinAmountDisplay } from '@/components/BitcoinAmountDisplay'
import { SendOnChainFeeSection } from '@/components/wallet/send/SendOnChainFeeSection'
import { UnilateralExitAutomationSection } from '@/components/wallet/unilateral-exit/UnilateralExitAutomationSection'
import { UnilateralExitFailureBanner } from '@/components/wallet/unilateral-exit/UnilateralExitFailureBanner'
import { StartUnilateralExitConfirmModal } from '@/components/wallet/unilateral-exit/StartUnilateralExitConfirmModal'
import { AbortUnilateralExitInfoModal } from '@/components/wallet/unilateral-exit/AbortUnilateralExitInfoModal'
import { AbortUnilateralExitConfirmModal } from '@/components/wallet/unilateral-exit/AbortUnilateralExitConfirmModal'
import { UnilateralExitTreeGraph } from '@/components/wallet/unilateral-exit/UnilateralExitTreeGraph'
import { UnilateralExitNodeDetailCard } from '@/components/wallet/unilateral-exit/UnilateralExitNodeDetailCard'
import { CopyableAbbreviatedVtxoOutpoint } from '@/components/wallet/unilateral-exit/CopyableAbbreviatedId'
import {
  useArkadeBalanceQuery,
  useArkadeBumperAddressQuery,
  useArkadeBumperInfoQuery,
  useArkadeExitCandidatesQuery,
  useArkadeUnilateralExitBatchEstimateQuery,
  useArkadeUnilateralExitTopologyQuery,
  useArkadeUnilateralExitsInProgressQuery,
} from '@/hooks/useArkadeQueries'
import { useArkadeLoadLifecycleSnapshot } from '@/hooks/useArkadeLifecycleSnapshots'
import { useEsploraFeePresets } from '@/hooks/useEsploraFeePresets'
import { useOnchainFeeRateSelection } from '@/hooks/useOnchainFeeRateSelection'
import {
  useIsUnilateralExitJobActive,
  useUnilateralExitActorSnapshot,
  useUnilateralExitLifecycleSnapshot,
  useVtxoExitSnapshots,
} from '@/hooks/useUnilateralExitLifecycleSnapshot'
import { useUnilateralExitAutomationSnapshot } from '@/hooks/useUnilateralExitAutomationSnapshot'
import { useUnilateralExitStepWaitingClock } from '@/hooks/useUnilateralExitStepWaitingClock'
import {
  useUnilateralExitControlHydrationEffects,
  useUnilateralExitControlSelectionEffects,
} from '@/hooks/useUnilateralExitControlPageEffects'
import { ARKADE_INFOMODE_IDS } from '@/lib/arkade/arkade-infomode'
import { isArkadeSupportedNetworkMode } from '@/lib/arkade/arkade-endpoints'
import { isArkadeActiveForNetworkMode } from '@/lib/arkade/arkade-utils'
import { arkadeUnilateralExitInProgressSats } from '@/lib/arkade/arkade-balance-display'
import { defaultMaxFeeRateSatPerVb } from '@/lib/arkade/unilateral-exit-automation-fees'
import { useUnilateralExitLifecyclePersistenceStore, emptyPersistedUnilateralExitJob } from '@/lib/wallet/lifecycle/unilateral-exit-lifecycle-persistence'
import { useUnilateralExitFailurePersistenceStore } from '@/lib/wallet/lifecycle/unilateral-exit-failure-persistence'
import { persistedUnilateralExitJobExists } from '@/lib/wallet/lifecycle/unilateral-exit-lifecycle-types'
import {
  resolveActiveArkadeWalletScope,
  resolveUnilateralExitJobOutpoints,
} from '@/lib/wallet/lifecycle/unilateral-exit-job-scope'
import { isCurrentStepRelayed } from '@/lib/arkade/unilateral-exit-broadcast'
import {
  formatUnilateralExitStepProgressDetail,
  isUnilateralExitProceedingAutomatically,
} from '@/lib/arkade/unilateral-exit-control-phase'
import { shouldShowUnilateralExitBranchCompleteStatus } from '@/lib/wallet/lifecycle/unilateral-exit/vtxo-exit-selectors'
import { resolveUnilateralExitTopologyOutpoints } from '@/lib/arkade/unilateral-exit-topology'
import { shouldLockUnilateralExitLeafSelection } from '@/lib/arkade/unilateral-exit-job-reconcile'
import {
  selectUnilateralExitControlJobState,
  selectCanAbortUnilateralExitOrchestration,
  selectUnilateralExitInProgressOverlay,
  selectUnilateralExitProceedButtonState,
  selectUnilateralExitProgressForDisplay,
} from '@/lib/wallet/lifecycle/unilateral-exit/unilateral-exit-selectors'
import { UNILATERAL_EXIT_MACHINE_STATE } from '@/lib/wallet/lifecycle/unilateral-exit/unilateral-exit-machine-types'
import {
  unilateralExitSnapshotIsInState,
  unilateralExitSnapshotIsProceeding,
} from '@/lib/wallet/lifecycle/unilateral-exit/unilateral-exit-snapshot'
import { toastUnilateralExitSettleResult } from '@/lib/wallet/lifecycle/unilateral-exit/unilateral-exit-settle'
import { userFacingErrorMessage } from '@/lib/shared/utils'
import { formatSatPerVbTwoDecimals } from '@/lib/esplora/esplora-fee-estimates'
import {
  abortUnilateralExitOrchestration,
  disableAutomaticUnilateralExit,
  enableAutomaticUnilateralExit,
  proceedManualUnilateralExitStep,
  setAutomaticUnilateralExitFeePreset,
  setAutomaticUnilateralExitMaxFeeRate,
  startAutomaticUnilateralExitAsync,
  startManualUnilateralExitAsync,
} from '@/lib/wallet/lifecycle/unilateral-exit/unilateral-exit-runtime'
import type { ArkadeVtxoOutpoint } from '@/workers/arkade-api'
import { selectCommittedNetworkMode, useWalletStore } from '@/stores/walletStore'
import { useUnilateralExitControlStore } from '@/stores/unilateralExitControlStore'
import {
  DesignCard,
  DesignCardContent,
  DesignCardDescription,
  DesignCardHeader,
  DesignCardTitle,
} from '@/components/design/DesignCard'
import { designCardCornerSizeClassName } from '@/components/design/design-card-corner'


const EMPTY_TOPOLOGY_OUTPOINTS: ArkadeVtxoOutpoint[] = []
const EMPTY_EXIT_CANDIDATES: { txid: string; vout: number; amountSats: number }[] = []

function totalSelectedSats(
  selected: ArkadeVtxoOutpoint[],
  candidates: { txid: string; vout: number; amountSats: number }[],
): number {
  return selected.reduce((total, outpoint) => {
    const row = candidates.find(
      (candidate) => candidate.txid === outpoint.txid && candidate.vout === outpoint.vout,
    )
    return total + (row?.amountSats ?? 0)
  }, 0)
}

export function UnilateralExitControlPage() {
  const queryClient = useQueryClient()
  const networkMode = useWalletStore(selectCommittedNetworkMode)
  const arkadeLoadSnapshot = useArkadeLoadLifecycleSnapshot()
  const activeWalletId = useWalletStore((state) => state.activeWalletId)
  const activeArkadeAccountId = useWalletStore((state) => state.activeArkadeAccountId)
  const balanceQuery = useArkadeBalanceQuery()
  const exitCandidatesQuery = useArkadeExitCandidatesQuery(true)
  const inProgressQuery = useArkadeUnilateralExitsInProgressQuery(true)
  const feePresetsQuery = useEsploraFeePresets(networkMode)
  const lifecycleSnapshot = useUnilateralExitLifecycleSnapshot()
  const actorSnapshot = useUnilateralExitActorSnapshot()
  const vtxoExitSnapshots = useVtxoExitSnapshots()
  const automationSnapshot = useUnilateralExitAutomationSnapshot()
  const lifecycleJobActive = useIsUnilateralExitJobActive()
  const automationPrefsHydrated = useUnilateralExitLifecyclePersistenceStore((state) => {
    if (
      activeWalletId == null ||
      activeArkadeAccountId == null ||
      !isArkadeSupportedNetworkMode(networkMode)
    ) {
      return false
    }
    return state.isHydrated({
      walletId: activeWalletId,
      networkMode,
      arkadeAccountId: activeArkadeAccountId,
    })
  })

  const selectedLeafOutpoints = useUnilateralExitControlStore(
    (state) => state.selectedLeafOutpoints,
  )
  const setSelectedLeafOutpoints = useUnilateralExitControlStore(
    (state) => state.setSelectedLeafOutpoints,
  )
  const toggleLeafTxGroup = useUnilateralExitControlStore((state) => state.toggleLeafTxGroup)
  const bumpGraphRenderEpoch = useUnilateralExitControlStore(
    (state) => state.bumpGraphRenderEpoch,
  )
  const resetControlStore = useUnilateralExitControlStore((state) => state.reset)
  const graphRenderEpoch = useUnilateralExitControlStore((state) => state.graphRenderEpoch)
  const [focusedNodeId, setFocusedNodeId] = useState<string | null>(null)
  const [startConfirmOpen, setStartConfirmOpen] = useState(false)
  const [abortInfoOpen, setAbortInfoOpen] = useState(false)
  const [abortConfirmOpen, setAbortConfirmOpen] = useState(false)

  const automationEnabled = actorSnapshot.context.automationEnabled
  const automationPausedReason = automationSnapshot.pausedReason
  const automationLastError = automationSnapshot.lastErrorMessage

  const isOnControlPage = useRouterState({
    select: (routerState) =>
      routerState.location.pathname === '/wallet/arkade/unilateral-exit',
  })

  const feeSelection = useOnchainFeeRateSelection(networkMode)
  const { effectiveFeeRate: manualFeeRateSatPerVb, ...feeRateUi } = feeSelection
  const presetSatPerVbByLabel =
    feePresetsQuery.data ?? feeRateUi.presetSatPerVbByLabel
  const automatedFeeRateSatPerVb =
    presetSatPerVbByLabel[automationSnapshot.prefs.feePresetLabel]
  const feeRateSatPerVb = automationEnabled
    ? automatedFeeRateSatPerVb
    : manualFeeRateSatPerVb

  const unilateralExitInProgressSats = arkadeUnilateralExitInProgressSats(
    balanceQuery.data ?? { confirmedSats: 0, totalSats: 0 },
  )
  const hasInProgressExits =
    unilateralExitInProgressSats > 0 || (inProgressQuery.data?.length ?? 0) > 0

  const persistedJob = useUnilateralExitLifecyclePersistenceStore((state) => {
    if (
      activeWalletId == null ||
      activeArkadeAccountId == null ||
      !isArkadeSupportedNetworkMode(networkMode)
    ) {
      return emptyPersistedUnilateralExitJob
    }
    return state.getJob(activeWalletId, networkMode, activeArkadeAccountId)
  })
  const persistedJobExists = persistedUnilateralExitJobExists(persistedJob)

  const persistedFailure = useUnilateralExitFailurePersistenceStore((state) => {
    if (
      activeWalletId == null ||
      activeArkadeAccountId == null ||
      !isArkadeSupportedNetworkMode(networkMode)
    ) {
      return null
    }
    return state.getFailure(activeWalletId, networkMode, activeArkadeAccountId)
  })

  const jobOutpoints = useMemo(
    () =>
      resolveUnilateralExitJobOutpoints({
        lifecycleOutpoints: lifecycleSnapshot.selectedLeafOutpoints,
        persistedJob,
        fallbackOutpoints:
          persistedJobExists || lifecycleJobActive ? [] : selectedLeafOutpoints,
      }),
    [
      lifecycleJobActive,
      lifecycleSnapshot.selectedLeafOutpoints,
      persistedJob,
      persistedJobExists,
      selectedLeafOutpoints,
    ],
  )

  const exitCandidateOutpoints = useMemo(
    () =>
      (exitCandidatesQuery.data ?? []).map((row) => ({
        txid: row.txid,
        vout: row.vout,
      })),
    [exitCandidatesQuery.data],
  )

  const hasBrowsableExitTrees =
    exitCandidateOutpoints.length > 0 || hasInProgressExits

  const inProgressOutpoints = useMemo(
    () =>
      (inProgressQuery.data ?? []).map((row) => ({
        txid: row.txid,
        vout: row.vout,
      })),
    [inProgressQuery.data],
  )

  const topologyOutpoints = useMemo(
    () =>
      resolveUnilateralExitTopologyOutpoints({
        authoritativeJobOutpoints: jobOutpoints,
        selectedLeafOutpoints: jobOutpoints,
        inProgressOutpoints,
        persistedJobOutpoints: persistedJob.selectedLeafOutpoints,
      }),
    [
      inProgressOutpoints,
      jobOutpoints,
      persistedJob.selectedLeafOutpoints,
    ],
  )

  const topologyRequestOutpoints =
    topologyOutpoints.length > 0 ? topologyOutpoints : EMPTY_TOPOLOGY_OUTPOINTS

  const topologyQuery = useArkadeUnilateralExitTopologyQuery({
    enabled: topologyOutpoints.length > 0 || hasBrowsableExitTrees,
    vtxoOutpoints: topologyRequestOutpoints,
  })

  const batchEstimateQuery = useArkadeUnilateralExitBatchEstimateQuery({
    enabled: jobOutpoints.length > 0,
    vtxoOutpoints: jobOutpoints,
    feeRateSatPerVb,
  })

  const pollBumperBalanceWhileUnderfunded =
    jobOutpoints.length > 0 &&
    batchEstimateQuery.data != null &&
    !batchEstimateQuery.data.bumperSufficient
  const bumperInfoQuery = useArkadeBumperInfoQuery(true, pollBumperBalanceWhileUnderfunded)
  const bumperAddressQuery = useArkadeBumperAddressQuery(true)
  const bumperAddress = bumperInfoQuery.data?.address ?? bumperAddressQuery.data ?? null

  const machineProceeding = unilateralExitSnapshotIsProceeding(actorSnapshot)

  useUnilateralExitControlHydrationEffects({
    isOnControlPage,
    bumpGraphRenderEpoch,
    activeWalletId,
    activeArkadeAccountId,
    networkMode,
    inProgressQueryIsLoading: inProgressQuery.isLoading,
    balanceQueryIsLoading: balanceQuery.isLoading,
    inProgressOutpoints,
    unilateralExitInProgressSats,
    queryClient,
    topologyRequestOutpoints,
  })

  useUnilateralExitControlSelectionEffects({
    lifecycleSelectedLeafOutpoints: lifecycleSnapshot.selectedLeafOutpoints,
    selectedLeafOutpoints,
    setSelectedLeafOutpoints,
    persistedJobOutpoints: persistedJob.selectedLeafOutpoints,
    persistedFailure,
    lifecycleJobActive,
    lifecyclePhase: lifecycleSnapshot.phase,
    persistedJobExists,
    actorSnapshot,
    exitCandidateOutpoints,
    resetControlStore,
    setFocusedNodeId,
  })

  const progress = selectUnilateralExitProgressForDisplay(actorSnapshot)
  const nodeStatuses = progress?.nodeStatuses ?? []
  const stepIndex = progress?.stepIndex ?? 0
  const wasmTotalSteps = progress?.totalSteps ?? 0
  const estimatedTotalSteps = batchEstimateQuery.data?.projectedUnrollSteps ?? 0
  const totalSteps = Math.max(wasmTotalSteps, estimatedTotalSteps)
  const batchEstimate = batchEstimateQuery.data
  const bumperLow = batchEstimate != null && !batchEstimate.bumperSufficient
  const { phase, jobActive, showStepProgress, isProceeding } = useMemo(
    () => selectUnilateralExitControlJobState(actorSnapshot, totalSteps),
    [actorSnapshot, totalSteps],
  )
  const proceedButton = useMemo(
    () =>
      selectUnilateralExitProceedButtonState(actorSnapshot, {
        jobOutpointsCount: jobOutpoints.length,
        automationEnabled,
        bumperLow: batchEstimate != null && !batchEstimate.bumperSufficient,
        batchEstimateLoading: batchEstimateQuery.isLoading,
        prefsHydrated: automationPrefsHydrated,
        lifecycleJobActive,
        phase,
      }),
    [
      actorSnapshot,
      automationEnabled,
      automationPrefsHydrated,
      batchEstimate,
      batchEstimateQuery.isLoading,
      jobOutpoints.length,
      lifecycleJobActive,
      phase,
    ],
  )
  const showAbortButton = useMemo(
    () =>
      selectCanAbortUnilateralExitOrchestration(actorSnapshot, {
        resolvedJobOutpointsCount: jobOutpoints.length,
        lifecycleJobActive,
        persistedJobExists,
      }),
    [
      actorSnapshot,
      jobOutpoints.length,
      lifecycleJobActive,
      persistedJobExists,
    ],
  )
  const inProgressOverlay = useMemo(
    () => selectUnilateralExitInProgressOverlay(actorSnapshot),
    [actorSnapshot],
  )
  const proceedingAutomatically = isUnilateralExitProceedingAutomatically({
    phase,
    hasPersistedFailure: persistedFailure != null,
    automationEnabled,
    automationPaused: automationPausedReason != null,
    jobInFlight: lifecycleJobActive || machineProceeding || isProceeding,
  })
  const currentStepRelayedSinceUnix = persistedJob.currentStepRelayedSinceUnix
  const stepWaitingDurationLabel = useUnilateralExitStepWaitingClock(
    currentStepRelayedSinceUnix,
  )

  const startableOutpoints = useMemo(
    () =>
      (exitCandidatesQuery.data ?? [])
        .filter((row) => row.canStartUnroll)
        .map((row) => ({ txid: row.txid, vout: row.vout })),
    [exitCandidatesQuery.data],
  )
  const selectionLocked = shouldLockUnilateralExitLeafSelection({
    lifecycleJobActive,
    persistedJobExists,
  })
  const selectedTotalSats = useMemo(
    () => totalSelectedSats(jobOutpoints, exitCandidatesQuery.data ?? EMPTY_EXIT_CANDIDATES),
    [jobOutpoints, exitCandidatesQuery.data],
  )
  const stepPackageFeeSats = useMemo(() => {
    if (batchEstimate == null || totalSteps === 0) return null
    return Math.ceil(
      (batchEstimate.estimatedPackageFeeSats / Math.max(batchEstimate.projectedUnrollSteps, 1)),
    )
  }, [batchEstimate, totalSteps])

  const walletScope = resolveActiveArkadeWalletScope()

  const handleProceedAutomaticallyChange = (enabled: boolean) => {
    if (walletScope == null) return
    if (enabled) {
      enableAutomaticUnilateralExit(
        walletScope,
        defaultMaxFeeRateSatPerVb(presetSatPerVbByLabel.High),
      )
      return
    }
    disableAutomaticUnilateralExit(walletScope)
  }

  const handleFeePresetChange = (
    preset: Parameters<typeof feeRateUi.handleSelectFeePreset>[0],
    rateSatPerVb: number,
  ) => {
    if (walletScope == null) return
    if (automationEnabled) {
      setAutomaticUnilateralExitFeePreset(walletScope, preset)
      return
    }
    feeRateUi.handleSelectFeePreset(preset, rateSatPerVb)
  }

  const handleMaxFeeRateChange = (maxFeeRateSatPerVb: number) => {
    if (walletScope == null) return
    setAutomaticUnilateralExitMaxFeeRate(walletScope, maxFeeRateSatPerVb)
  }

  const handleProceedClick = () => {
    if (proceedButton.canProceedStep) {
      void handleProceed()
      return
    }
    setStartConfirmOpen(true)
  }

  const handleAbortConfirm = () => {
    if (walletScope == null) return
    void abortUnilateralExitOrchestration(walletScope, jobOutpoints)
  }

  const handleProceed = async () => {
    if (jobOutpoints.length === 0) {
      toast.error('Select at least one exit-eligible VTXO leaf.')
      return
    }
    if (walletScope == null) return
    if (!automationPrefsHydrated) {
      toast.error('Automation settings are still loading. Try again in a moment.')
      return
    }

    try {
      if (!lifecycleJobActive) {
        if (automationEnabled) {
          enableAutomaticUnilateralExit(
            walletScope,
            defaultMaxFeeRateSatPerVb(presetSatPerVbByLabel.High),
          )
          const settled = await startAutomaticUnilateralExitAsync({
            walletScope,
            outpoints: jobOutpoints,
          })
          toastUnilateralExitSettleResult(settled, 'Automatic unilateral exit started.')
          return
        }
        const settled = await startManualUnilateralExitAsync({
          walletScope,
          outpoints: jobOutpoints,
          feeRateSatPerVb,
        })
        toastUnilateralExitSettleResult(settled, 'Unroll step submitted.')
        return
      }

      if (automationEnabled) {
        enableAutomaticUnilateralExit(
          walletScope,
          defaultMaxFeeRateSatPerVb(presetSatPerVbByLabel.High),
        )
      }
      const settled = await proceedManualUnilateralExitStep({ feeRateSatPerVb })
      if (!automationEnabled) {
        toastUnilateralExitSettleResult(settled, 'Unroll step submitted.')
      }
    } catch (error) {
      toast.error(userFacingErrorMessage(error) || 'Unroll step failed.')
    }
  }

  if (!isArkadeActiveForNetworkMode(networkMode)) {
    return (
      <div className="space-y-4">
        <PageHeader title="Unilateral exit control" icon={ArkadeIcon} />
        <DesignCardDescription>Arkade is not enabled for this network.</DesignCardDescription>
        <DesignButton type="button" appearance="secondary" asChild>
          <Link to="/wallet/management">Back to Management</Link>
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

  return (
    <div className="flex flex-col gap-6">
      <StartUnilateralExitConfirmModal
        open={startConfirmOpen}
        onOpenChange={setStartConfirmOpen}
        onConfirm={() => {
          void handleProceed()
        }}
      />
      <AbortUnilateralExitInfoModal
        open={abortInfoOpen}
        onOpenChange={setAbortInfoOpen}
        onContinue={() => setAbortConfirmOpen(true)}
      />
      <AbortUnilateralExitConfirmModal
        open={abortConfirmOpen}
        onOpenChange={setAbortConfirmOpen}
        onConfirm={handleAbortConfirm}
      />
      <div className="flex flex-col gap-4">
        <PageHeader
          title={hasInProgressExits ? 'Control unilateral exit' : 'Unilateral exit control'}
          icon={ArkadeIcon}
        />
        <DesignCardDescription>
          <InfomodeWrapper
            infoId={ARKADE_INFOMODE_IDS.unilateralExit}
            infoComponent={ArkadeUnilateralExitInfomodeContent}
            as="span"
          >
            Tap a node to inspect it. Select leaf VTXOs for exit in the detail panel (all outpoints on a leaf move together).
          </InfomodeWrapper>
        </DesignCardDescription>

        <UnilateralExitFailureBanner />

        {!hasBrowsableExitTrees && topologyOutpoints.length === 0 ? (
          <div
            className={`flex h-[min(480px,55vh)] min-h-[320px] w-full items-center justify-center bg-[var(--design-elevation-3)] ${designCardCornerSizeClassName.regular}`}
            data-testid="unilateral-exit-tree-idle"
          >
            <DesignCardDescription>
              No exit-eligible VTXOs right now. Board Arkade funds or sync with the operator, then
              return here to select leaves in the tree.
            </DesignCardDescription>
          </div>
        ) : topologyQuery.isError && topologyQuery.data == null ? (
          <div
            className={`flex h-[320px] min-h-[280px] w-full items-center justify-center bg-[var(--design-elevation-3)] ${designCardCornerSizeClassName.regular}`}
            data-testid="unilateral-exit-tree-error"
          >
            <p className="design-type-regular text-[var(--design-status-error-foreground)]">
              {userFacingErrorMessage(topologyQuery.error) || 'Failed to load exit tree.'}
            </p>
          </div>
        ) : (
          <>
            {topologyQuery.isError ? (
              <p className="design-type-regular text-[var(--design-status-error-foreground)]" data-testid="unilateral-exit-tree-refresh-error">
                Could not refresh exit tree. Showing the last loaded view.
              </p>
            ) : null}
            <UnilateralExitTreeGraph
              renderEpoch={graphRenderEpoch}
              topology={topologyQuery.data}
              selectedLeafOutpoints={jobOutpoints}
              nodeStatuses={nodeStatuses}
              vtxoExitSnapshots={vtxoExitSnapshots}
              inProgressOverlay={inProgressOverlay}
              proceedingAutomatically={proceedingAutomatically}
              focusedNodeId={focusedNodeId}
              onNodeFocus={setFocusedNodeId}
              onReadyToProceed={handleProceedClick}
              readyToProceedDisabled={proceedButton.disabled}
            />
          </>
        )}

        {showStepProgress && (
          <DesignCardDescription
            data-testid="unilateral-exit-step-progress"
            data-step-index={stepIndex}
            data-total-steps={totalSteps}
            data-progress-phase={phase}
            data-step-relayed={String(isCurrentStepRelayed(progress))}
          >
            Step {Math.min(stepIndex + 1, totalSteps)} of {totalSteps}
            {formatUnilateralExitStepProgressDetail({
              phase,
              hasPersistedFailure: persistedFailure != null,
              stepWaitingDurationLabel,
              proceedingAutomatically,
            })}
          </DesignCardDescription>
        )}

        {topologyQuery.data != null && focusedNodeId != null && (
          <UnilateralExitNodeDetailCard
            topology={topologyQuery.data}
            focusedNodeId={focusedNodeId}
            nodeStatuses={nodeStatuses}
            selectedLeafOutpoints={jobOutpoints}
            onToggleLeafTxGroup={toggleLeafTxGroup}
            startableOutpoints={startableOutpoints}
            selectionLocked={selectionLocked}
            vtxoExitSnapshots={vtxoExitSnapshots}
          />
        )}

        {shouldShowUnilateralExitBranchCompleteStatus({
          jobActive: lifecycleJobActive || machineProceeding || isProceeding,
          hasPersistedFailure: persistedFailure != null,
          vtxoExitSnapshots,
        }) ? (
          <DesignCardDescription
            data-testid="unilateral-exit-branch-complete"
          >
            Branch complete. Coins can be claimed via{' '}
            <Link
              to="/wallet/arkade/complete-unilateral-exit"
              className="text-link underline-offset-4 hover:underline"
            >
              complete unilateral exit
            </Link>
            .
          </DesignCardDescription>
        ) : null}
        {unilateralExitSnapshotIsInState(actorSnapshot, UNILATERAL_EXIT_MACHINE_STATE.error) &&
        actorSnapshot.context.lastErrorMessage != null ? (
          <p
            className="design-type-regular text-[var(--design-status-error-foreground)]"
            data-testid="unilateral-exit-step-error"
            role="alert"
          >
            {userFacingErrorMessage(actorSnapshot.context.lastErrorMessage)}{' '}
            Click Proceed to retry this step.
          </p>
        ) : null}
      </div>

      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <DesignCard>
          <DesignCardHeader>
            <DesignCardTitle>Selected leaves</DesignCardTitle>
          </DesignCardHeader>
          <DesignCardContent className="space-y-3">
            {jobOutpoints.length === 0 ? (
              <DesignCardDescription>
                Open a leaf node in the tree and enable &quot;Select for exit&quot; in the detail panel.
              </DesignCardDescription>
            ) : (
              <ul className="space-y-1" data-testid="unilateral-exit-selected-leaves">
                {jobOutpoints.map((outpoint) => (
                  <li key={`${outpoint.txid}:${outpoint.vout}`}>
                    <CopyableAbbreviatedVtxoOutpoint txid={outpoint.txid} vout={outpoint.vout} />
                  </li>
                ))}
              </ul>
            )}
            {selectedTotalSats > 0 && (
              <p className="design-type-regular">
                Total: <BitcoinAmountDisplay amountSats={selectedTotalSats} />
              </p>
            )}
          </DesignCardContent>
        </DesignCard>

        <DesignCard>
          <DesignCardHeader>
            <DesignCardTitle>
              <InfomodeWrapper
                infoId={ARKADE_INFOMODE_IDS.bumperWallet}
                infoComponent={ArkadeBumperWalletInfomodeContent}
                as="span"
              >
                Bumper wallet
              </InfomodeWrapper>
            </DesignCardTitle>
          </DesignCardHeader>
          <DesignCardContent className="space-y-2">
            <p className="design-type-regular" data-testid="unilateral-exit-bumper-balance">
              <BitcoinAmountDisplay amountSats={bumperInfoQuery.data?.balanceSats ?? 0} />
            </p>
            {bumperAddress != null && (
              <p className="design-type-addresses break-all text-muted-foreground" data-testid="arkade-bumper-address">
                {bumperAddress}
              </p>
            )}
            {bumperLow && (
              <p className="design-type-regular text-[var(--design-status-error-foreground)]">
                Insufficient bumper balance.{' '}
                <Link to="/wallet/send" className="underline">
                  Fund bumper wallet
                </Link>
              </p>
            )}
          </DesignCardContent>
        </DesignCard>

        <UnilateralExitAutomationSection
          proceedAutomatically={automationEnabled}
          feePresetLabel={automationSnapshot.prefs.feePresetLabel}
          maxFeeRateSatPerVb={automationSnapshot.prefs.maxFeeRateSatPerVb}
          presetSatPerVbByLabel={presetSatPerVbByLabel}
          feeEstimatesRefreshing={feePresetsQuery.isFetching || feeRateUi.feeEstimatesRefreshing}
          isPending={machineProceeding || !automationPrefsHydrated}
          pausedReason={automationPausedReason ?? undefined}
          lastErrorMessage={automationLastError ?? undefined}
          onProceedAutomaticallyChange={handleProceedAutomaticallyChange}
          onFeePresetChange={handleFeePresetChange}
          onMaxFeeRateChange={handleMaxFeeRateChange}
        />

        {!automationEnabled ? (
          <DesignCard>
            <DesignCardContent className="pt-6">
              <SendOnChainFeeSection
                feePresetSelection={feeRateUi.feePresetSelection}
                presetSatPerVbByLabel={feeRateUi.presetSatPerVbByLabel}
                feeEstimatesRefreshing={feeRateUi.feeEstimatesRefreshing}
                customFeeRate={feeRateUi.customFeeRate}
                useCustomFee={feeRateUi.useCustomFee}
                isPending={machineProceeding}
                onSelectPreset={feeRateUi.handleSelectFeePreset}
                setCustomFeeRate={feeRateUi.setCustomFeeRate}
                onSelectCustomMode={feeRateUi.handleSelectCustomMode}
              />
            </DesignCardContent>
          </DesignCard>
        ) : null}

        {jobOutpoints.length > 0 && (batchEstimateQuery.isLoading || batchEstimate != null) ? (
          <DesignCard>
            <DesignCardHeader>
              <DesignCardTitle>Batch estimate</DesignCardTitle>
            </DesignCardHeader>
            <DesignCardContent className="design-type-regular space-y-1">
              {batchEstimateQuery.isLoading ? (
                <DesignCardDescription>Estimating package fees…</DesignCardDescription>
              ) : null}
              {batchEstimate != null ? (
                <div className="space-y-1" data-testid="unilateral-exit-batch-fee">
                  <p>
                    Batch estimate ({batchEstimate.projectedUnrollSteps} steps):{' '}
                    <BitcoinAmountDisplay amountSats={batchEstimate.estimatedPackageFeeSats} />
                  </p>
                  {jobActive && stepPackageFeeSats != null && (
                    <DesignCardDescription>
                      This step at {formatSatPerVbTwoDecimals(feeRateSatPerVb)} sat/vB ≈{' '}
                      <BitcoinAmountDisplay amountSats={stepPackageFeeSats} />
                    </DesignCardDescription>
                  )}
                </div>
              ) : null}
            </DesignCardContent>
          </DesignCard>
        ) : null}

        {(proceedButton.visible || showAbortButton) && (
          <div className="flex w-full flex-col gap-2 md:col-span-2 xl:col-span-3">
            {proceedButton.visible && (
              <DesignButton
                type="button"
                className="w-full"
                data-testid="unilateral-exit-proceed"
                disabled={proceedButton.disabled}
                onClick={handleProceedClick}
                icon={
                  proceedButton.showSpinner ? (
                    <Loader2 className="animate-spin" />
                  ) : undefined
                }
              >
                {proceedButton.label}
              </DesignButton>
            )}

            {showAbortButton && (
              <DesignDestructiveButton
                type="button"
                className="w-full"
                data-testid="unilateral-exit-abort"
                onClick={() => setAbortInfoOpen(true)}
              >
                Abort unilateral exit
              </DesignDestructiveButton>
            )}
          </div>
        )}

        <DesignButton
          type="button"
          appearance="secondary"
          className="w-full md:col-span-2 xl:col-span-3"
          asChild
        >
          <Link to="/wallet/management">Back to Management</Link>
        </DesignButton>
      </section>
    </div>
  )
}
