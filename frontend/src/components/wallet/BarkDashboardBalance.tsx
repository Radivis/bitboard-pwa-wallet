import { Link } from '@tanstack/react-router'
import { Loader2, SquareArrowLeftEnter, SquareArrowRightExit } from 'lucide-react'
import { FiatBtcAmountDisplay } from '@/components/FiatBtcAmountDisplay'
import { BarkIcon } from '@/components/icons/BarkIcon'
import { BarkNextRefreshHint } from '@/components/bark/BarkNextRefreshHint'
import { BarkSessionLoadError } from '@/components/bark/BarkSessionLoadError'
import { BarkSessionLoading } from '@/components/bark/BarkSessionLoading'
import { DesignButton } from '@/components/design/DesignButton'
import {
  DesignCard,
  DesignCardContent,
  DesignCardHeader,
  DesignCardTitle,
  DesignCardDescription,
} from '@/components/design/DesignCard'
import { BarkPendingActionBanner } from '@/components/wallet/BarkPendingActionBanner'
import { DashboardAdvancedActionsLink } from '@/components/wallet/DashboardAdvancedActionsLink'
import { RailSyncControl } from '@/components/wallet/RailSyncControl'
import { RailSyncErrorBanner } from '@/components/wallet/RailSyncErrorBanner'
import { useBarkLoadLifecycleSnapshot } from '@/hooks/useBarkLoadLifecycleSnapshot'
import { useBarkSyncLifecycleSnapshot } from '@/hooks/useBarkSyncLifecycleSnapshot'
import { useBarkManualSyncMutation } from '@/hooks/useRailManualSyncMutations'
import {
  useMainnetFiatAmountProps,
  type MainnetFiatAmountDisplayProps,
} from '@/hooks/useMainnetFiatAmountProps'
import { isBarkDashboardBalanceVisible } from '@/lib/bark/bark-dashboard-visibility'
import { isBarkActiveForNetworkMode } from '@/lib/bark/bark-utils'
import {
  networkSwitchDashboardLoadingMessage,
  useDashboardStore,
} from '@/stores/dashboardStore'
import {
  barkRefreshNoticeText,
  barkRefreshWarningText,
  type BarkRefreshStatus,
} from '@/lib/bark/bark-refresh-status'
import { useFeatureStore } from '@/stores/featureStore'
import {
  selectCommittedNetworkMode,
  useWalletStore,
} from '@/stores/walletStore'

export function BarkDashboardBalance() {
  const networkMode = useWalletStore(selectCommittedNetworkMode)
  const isBarkEnabled = useFeatureStore((featureState) => featureState.isBarkEnabled)
  const loadSnapshot = useBarkLoadLifecycleSnapshot()
  const syncSnapshot = useBarkSyncLifecycleSnapshot()
  const barkManualSync = useBarkManualSyncMutation()
  const fiatAmount = useMainnetFiatAmountProps()
  const fiatAmountProps: MainnetFiatAmountDisplayProps = {
    showFiatLayout: fiatAmount.showFiatLayout,
    btcPriceInFiat: fiatAmount.btcPriceInFiat,
    currency: fiatAmount.currency,
    rateLoading: fiatAmount.rateLoading,
  }

  const switchLoading = useDashboardStore((state) => state.networkSwitchLoading)
  const barkAppliesDuringSwitch =
    switchLoading?.includeLayer2Rails === true &&
    (isBarkActiveForNetworkMode(networkMode) ||
      isBarkActiveForNetworkMode(switchLoading.networkMode))
  const show =
    isBarkDashboardBalanceVisible({
      networkMode,
      isBarkEnabled,
      loadPhase: loadSnapshot.loadPhase,
    }) || barkAppliesDuringSwitch
  if (!show) return null

  const spendableSats = syncSnapshot.spendableSats
  const lockedSats = syncSnapshot.lockedSats ?? 0
  const exitingSats = syncSnapshot.exitingSats ?? 0
  const totalSats = spendableSats == null ? null : spendableSats + lockedSats
  const isSyncing = syncSnapshot.syncPhase === 'syncing' || barkManualSync.isPending
  const showEstablishingSession =
    loadSnapshot.loadPhase === 'loading' && spendableSats == null
  const showSyncPlaceholder =
    loadSnapshot.loadPhase === 'loaded' && isSyncing && spendableSats == null

  return (
    <DesignCard
      data-testid="dashboard-bark-balance-card"
      data-rail-bark-load={loadSnapshot.loadPhase}
      data-rail-bark-sync={syncSnapshot.syncPhase}
    >
      <DesignCardHeader>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <DesignCardTitle>
            <BarkIcon className="h-4 w-4" />
            Bark balance
          </DesignCardTitle>
          <RailSyncControl
            rail="bark"
            syncLabel="Sync Bark"
            syncPhase={syncSnapshot.syncPhase}
            lastSyncedAt={syncSnapshot.lastSuccessfulSyncAt}
            onSync={() => barkManualSync.mutate()}
            isSyncPending={barkManualSync.isPending}
            railConfigured={loadSnapshot.loadPhase === 'loaded'}
            syncErrorMessage={syncSnapshot.errorMessage}
            syncErrorDetailInBanner={loadSnapshot.loadPhase === 'loaded'}
          />
        </div>
      </DesignCardHeader>
      <DesignCardContent className="space-y-2">
        {barkAppliesDuringSwitch && switchLoading != null ? (
          <BarkSessionLoading
            embedded
            heading={networkSwitchDashboardLoadingMessage(switchLoading.networkMode)}
          />
        ) : (
          <>
        <BarkNextRefreshHint />
        {loadSnapshot.loadPhase === 'load-error' ? (
          <BarkSessionLoadError embedded errorMessage={loadSnapshot.errorMessage} />
        ) : null}
        {showEstablishingSession ? <BarkSessionLoading embedded /> : null}
        {showSyncPlaceholder ? (
          <DesignCardDescription className="flex items-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            Loading…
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
        {totalSats != null && spendableSats != null ? (
          <FiatBtcAmountDisplay
            amountSats={totalSats}
            {...fiatAmountProps}
            amountTypography="largeBalances"
            data-testid="dashboard-bark-balance-amount"
          />
        ) : null}
        {spendableSats != null && (lockedSats > 0 || exitingSats > 0) ? (
          <DesignCardDescription
            className="space-y-1"
            data-testid="dashboard-bark-balance-subbalances"
          >
            <BarkSubBalanceRow
              label="Spendable"
              amountSats={spendableSats}
              fiatAmountProps={fiatAmountProps}
              testId="dashboard-bark-balance-spendable"
            />
            {lockedSats > 0 ? (
              <BarkSubBalanceRow
                label="Locked"
                amountSats={lockedSats}
                fiatAmountProps={fiatAmountProps}
                testId="dashboard-bark-balance-locked"
              />
            ) : null}
            {exitingSats > 0 ? (
              <BarkSubBalanceRow
                label="Exiting"
                amountSats={exitingSats}
                fiatAmountProps={fiatAmountProps}
                testId="dashboard-bark-balance-exiting"
              />
            ) : null}
          </DesignCardDescription>
        ) : null}
        <BarkPendingActionBanner />
        <BarkRefreshStatusLine status={syncSnapshot.refreshStatus} />
        <div className="flex flex-wrap gap-2">
          <DesignButton type="button" appearance="secondary" asChild>
            <Link to="/wallet/bark/board" data-testid="dashboard-bark-board-link">
              <SquareArrowLeftEnter aria-hidden />
              Board
            </Link>
          </DesignButton>
          <DesignButton type="button" appearance="secondary" asChild>
            <Link to="/wallet/bark/offboard" data-testid="dashboard-bark-offboard-link">
              <SquareArrowRightExit aria-hidden />
              Offboard
            </Link>
          </DesignButton>
          <DashboardAdvancedActionsLink section="bark" />
        </div>
          </>
        )}
      </DesignCardContent>
    </DesignCard>
  )
}

function BarkSubBalanceRow({
  label,
  amountSats,
  fiatAmountProps,
  testId,
}: {
  label: string
  amountSats: number
  fiatAmountProps: MainnetFiatAmountDisplayProps
  testId: string
}) {
  return (
    <div className="flex flex-wrap items-baseline gap-2">
      <span>{label}</span>
      <FiatBtcAmountDisplay
        amountSats={amountSats}
        {...fiatAmountProps}
        isDetail
        amountTypography="smallBalances"
        data-testid={testId}
      />
    </div>
  )
}

function BarkRefreshStatusLine({ status }: { status: BarkRefreshStatus | undefined }) {
  const notice = status == null ? null : barkRefreshNoticeText(status)
  if (notice != null) {
    return (
      <DesignCardDescription data-testid="dashboard-bark-refresh-notice">
        {notice}
      </DesignCardDescription>
    )
  }
  const warning = status == null ? null : barkRefreshWarningText(status)
  if (warning == null) return null
  return (
    <p className="design-type-regular text-[var(--design-status-error-foreground)]" data-testid="dashboard-bark-refresh-warning">
      {warning}
    </p>
  )
}
