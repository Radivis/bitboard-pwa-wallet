import { DesignButton } from '@/components/design/DesignButton'
import {
  DesignCard,
  DesignCardContent,
  DesignCardHeader,
  DesignCardTitle,
  DesignCardDescription,
} from '@/components/design/DesignCard'
import { DesignCheckbox } from '@/components/design/DesignCheckbox'
import { DesignSwitch } from '@/components/design/DesignSwitch'
import { AutomatedFeeCapControls } from '@/components/wallet/AutomatedFeeCapControls'
import { SendOnChainFeeSection } from '@/components/wallet/send/SendOnChainFeeSection'
import { BarkEmergencyExitFundingBanner } from '@/components/bark/BarkEmergencyExitFundingBanner'
import { BarkExitTreeGraph } from '@/components/bark/BarkExitTreeGraph'
import { barkEmergencyExitStateLabel } from '@/lib/bark/bark-emergency-exit'
import { BARK_EMERGENCY_EXIT_AUTOMATION_PAUSE_LABELS } from '@/lib/bark/bark-emergency-exit-automated-fee'
import { formatSatPerVbTwoDecimals, type SendFeePresetLabel } from '@/lib/esplora/esplora-fee-estimates'
import { formatSats } from '@/lib/wallet/bitcoin-utils'
import {
  barkEmergencyExitAmountLabel,
  BARK_EMERGENCY_EXIT_CLAIM_NOTE,
  type BarkEmergencyExitReview,
} from '@/hooks/useBarkEmergencyExitPage'
import type { BarkEmergencyExitFundingStatus } from '@/lib/bark/bark-emergency-exit-funding-status'
import type { BarkEmergencyExitAutomationPauseReason } from '@/stores/barkEmergencyExitAutomationStore'
import type { BarkEmergencyExitRow, BarkExitGraphNode, BarkVtxoRow } from '@/workers/bark-api'
import { Loader2 } from 'lucide-react'

export const BARK_EMERGENCY_EXIT_AUTOMATION_NOTE =
  'Automatic proceeding requires the app to stay unlocked and this wallet to stay on this network. This process cannot be delegated.'

export function BarkEmergencyExitTreeCard({
  nodes,
  exitRows,
  emptySelection,
  errorMessage,
  vtxoRows,
  fundingStatus,
  unfundedParentTxids,
}: {
  nodes: BarkExitGraphNode[] | undefined
  exitRows: BarkEmergencyExitRow[]
  emptySelection: boolean
  errorMessage: string | null
  vtxoRows: BarkVtxoRow[]
  fundingStatus: BarkEmergencyExitFundingStatus | null
  unfundedParentTxids: readonly string[]
}) {
  return (
    <DesignCard>
      <DesignCardHeader>
        <DesignCardTitle>Exit tree</DesignCardTitle>
      </DesignCardHeader>
      <DesignCardContent className="space-y-3">
        <BarkExitTreeGraph
          nodes={nodes}
          exitRows={exitRows}
          emptySelection={emptySelection}
          errorMessage={errorMessage}
          vtxoRows={vtxoRows}
          unfundedParentTxids={unfundedParentTxids}
        />
        <BarkEmergencyExitFundingBanner status={fundingStatus} />
      </DesignCardContent>
    </DesignCard>
  )
}

export function BarkEmergencyExitStartCard({
  wholeWallet,
  spendableVtxos,
  selectedIds,
  review,
  busyAction,
  startBlocked,
  onWholeWalletChange,
  onToggleVtxo,
  onReview,
  onStart,
}: {
  wholeWallet: boolean
  spendableVtxos: BarkVtxoRow[]
  selectedIds: string[]
  review: BarkEmergencyExitReview | null
  busyAction: string | null
  startBlocked: boolean
  onWholeWalletChange: (checked: boolean) => void
  onToggleVtxo: (vtxoId: string) => void
  onReview: () => void
  onStart: () => void
}) {
  return (
    <DesignCard>
      <DesignCardHeader>
        <DesignCardTitle>Start an exit</DesignCardTitle>
      </DesignCardHeader>
      <DesignCardContent className="space-y-3">
        <label className="design-type-regular flex items-center gap-2">
          <DesignCheckbox
            data-testid="bark-emergency-exit-whole-wallet"
            checked={wholeWallet}
            onChange={(event) => onWholeWalletChange(event.target.checked)}
          />
          Exit the whole wallet
        </label>
        <ul className="space-y-2">
          {spendableVtxos.map((row) => (
            <SpendableVtxoRow
              key={row.id}
              row={row}
              checked={!wholeWallet && selectedIds.includes(row.id)}
              disabled={wholeWallet}
              onToggle={() => onToggleVtxo(row.id)}
            />
          ))}
        </ul>
        <DesignButton
          type="button"
          data-testid="bark-emergency-exit-review"
          disabled={busyAction != null}
          onClick={onReview}
        >
          Review emergency exit
        </DesignButton>
        {review != null ? (
          <div className="design-type-regular space-y-1" data-testid="bark-emergency-exit-fee-review">
            <p data-testid="bark-emergency-exit-fee-rate">
              Fee rate {formatSatPerVbTwoDecimals(review.estimate.feeRateSatPerVb)} sat/vB
            </p>
            <p data-testid="bark-emergency-exit-broadcast-fee">
              Broadcast fee {formatSats(review.estimate.exitBroadcastFeeSats)}
            </p>
            <p data-testid="bark-emergency-exit-claim-fee">
              Claim fee {formatSats(review.estimate.claimFeeSats)}
            </p>
            <p data-testid="bark-emergency-exit-tx-count">
              Transactions to broadcast {review.estimate.txsToBroadcast}
            </p>
            {startBlocked ? (
              <p data-testid="bark-emergency-exit-start-blocked">
                Confirmed on-chain balance is below the broadcast fee.
              </p>
            ) : null}
          </div>
        ) : null}
        {review != null ? (
          <DesignButton
            type="button"
            data-testid="bark-emergency-exit-start"
            disabled={startBlocked || busyAction != null}
            onClick={onStart}
          >
            Start emergency exit
          </DesignButton>
        ) : null}
      </DesignCardContent>
    </DesignCard>
  )
}

export function BarkEmergencyExitFeeCard({
  busyAction,
  proceedAutomatically,
  proceedAutomaticallyPending,
  pausedReason,
  manualFeePresetSelection,
  automatedFeePresetLabel,
  presetSatPerVbByLabel,
  feeEstimatesRefreshing,
  customFeeRate,
  useCustomFee,
  maxFeeRateSatPerVb,
  onSelectManualPreset,
  onSelectAutomaticPreset,
  setCustomFeeRate,
  onSelectCustomMode,
  onMaxFeeRateChange,
}: {
  busyAction: string | null
  proceedAutomatically: boolean
  proceedAutomaticallyPending: boolean
  pausedReason: BarkEmergencyExitAutomationPauseReason | null
  manualFeePresetSelection: SendFeePresetLabel
  automatedFeePresetLabel: SendFeePresetLabel
  presetSatPerVbByLabel: Record<SendFeePresetLabel, number>
  feeEstimatesRefreshing: boolean
  customFeeRate: string
  useCustomFee: boolean
  maxFeeRateSatPerVb: number
  onSelectManualPreset: (preset: SendFeePresetLabel, rateSatPerVb: number) => void
  onSelectAutomaticPreset: (preset: SendFeePresetLabel, rateSatPerVb: number) => void
  setCustomFeeRate: (value: string) => void
  onSelectCustomMode: () => void
  onMaxFeeRateChange: (maxFeeRateSatPerVb: number) => void
}) {
  const controlsPending = busyAction != null || proceedAutomaticallyPending

  return (
    <DesignCard data-testid="bark-emergency-exit-fee-card">
      <DesignCardHeader>
        <DesignCardTitle>Fee rate</DesignCardTitle>
      </DesignCardHeader>
      <DesignCardContent className="space-y-4">
        {proceedAutomatically ? (
          <AutomatedFeeCapControls
            warningTestId="bark-emergency-exit-max-fee-warning"
            maxFeeInputId="bark-emergency-exit-max-fee-rate"
            maxFeeTestId="bark-emergency-exit-max-fee-rate"
            maxFeeRateSatPerVb={maxFeeRateSatPerVb}
            onMaxFeeRateChange={onMaxFeeRateChange}
            feePresetSelection={automatedFeePresetLabel}
            presetSatPerVbByLabel={presetSatPerVbByLabel}
            feeEstimatesRefreshing={feeEstimatesRefreshing}
            isPending={controlsPending}
            onSelectPreset={onSelectAutomaticPreset}
          />
        ) : (
          <SendOnChainFeeSection
            feePresetSelection={manualFeePresetSelection}
            presetSatPerVbByLabel={presetSatPerVbByLabel}
            feeEstimatesRefreshing={feeEstimatesRefreshing}
            customFeeRate={customFeeRate}
            useCustomFee={useCustomFee}
            isPending={controlsPending}
            onSelectPreset={onSelectManualPreset}
            setCustomFeeRate={setCustomFeeRate}
            onSelectCustomMode={onSelectCustomMode}
          />
        )}
        {proceedAutomatically && pausedReason != null ? (
          <p
            className="design-type-regular text-amber-700 dark:text-amber-400"
            data-testid="bark-emergency-exit-automation-paused"
          >
            {BARK_EMERGENCY_EXIT_AUTOMATION_PAUSE_LABELS[pausedReason]}
          </p>
        ) : null}
      </DesignCardContent>
    </DesignCard>
  )
}

export function BarkEmergencyExitLiveCard({
  rows,
  liveExitsLoading,
  liveExitsError,
  vtxoRows,
  busyAction,
  proceedAutomatically,
  proceedAutomaticallyPending,
  automaticProgressInFlight,
  automaticProgressError,
  automationPaused,
  onProceedAutomaticallyChange,
  onProgress,
  onCancel,
}: {
  rows: BarkEmergencyExitRow[]
  liveExitsLoading: boolean
  liveExitsError: string | null
  vtxoRows: BarkVtxoRow[]
  busyAction: string | null
  proceedAutomatically: boolean
  proceedAutomaticallyPending: boolean
  automaticProgressInFlight: boolean
  automaticProgressError: string | null
  automationPaused: boolean
  onProceedAutomaticallyChange: (enabled: boolean) => void
  onProgress: () => void
  onCancel: (vtxoId: string) => void
}) {
  const progressDisabled = busyAction != null || proceedAutomatically
  const exitInProgress = rows.length > 0
  const showAutomaticStatus =
    exitInProgress &&
    proceedAutomatically &&
    !automationPaused &&
    (automaticProgressInFlight || automaticProgressError == null)
  return (
    <DesignCard data-testid="bark-emergency-exit-live-card">
      <DesignCardHeader>
        <DesignCardTitle>Live exits</DesignCardTitle>
      </DesignCardHeader>
      <DesignCardContent className="space-y-3">
        <ProceedAutomaticallySwitch
          proceedAutomatically={proceedAutomatically}
          disabled={busyAction != null || proceedAutomaticallyPending}
          onProceedAutomaticallyChange={onProceedAutomaticallyChange}
        />
        <DesignButton
          type="button"
          data-testid="bark-emergency-exit-progress"
          disabled={progressDisabled}
          onClick={onProgress}
          icon={
            exitInProgress && automaticProgressInFlight ? (
              <Loader2 className="animate-spin" aria-hidden />
            ) : undefined
          }
        >
          Progress
        </DesignButton>
        {showAutomaticStatus ? (
          <DesignCardDescription data-testid="bark-emergency-exit-automatic-status">
            {automaticProgressInFlight ? 'Proceeding…' : 'Waiting for the next block.'}
          </DesignCardDescription>
        ) : null}
        {exitInProgress && proceedAutomatically && automaticProgressError != null ? (
          <p
            className="design-type-regular min-w-0 break-all text-[var(--design-status-error-foreground)]"
            role="alert"
            data-testid="bark-emergency-exit-automatic-progress-error"
          >
            {automaticProgressError}
          </p>
        ) : null}
        {liveExitsError != null ? (
          <p className="design-type-regular text-[var(--design-status-error-foreground)]" role="alert" data-testid="bark-emergency-exit-list-error">
            {liveExitsError}
          </p>
        ) : null}
        {liveExitsLoading ? (
          <DesignCardDescription data-testid="bark-emergency-exit-list-loading">
            Loading live exits…
          </DesignCardDescription>
        ) : null}
        <ul className="space-y-2">
          {rows.map((row) => (
            <li
              key={row.vtxoId}
              className="design-type-regular flex items-center justify-between gap-3"
              data-testid={`bark-emergency-exit-row-${row.vtxoId}`}
            >
              <span>
                <span className="design-type-addresses">{row.vtxoId}</span>
                {' · '}
                {barkEmergencyExitAmountLabel(vtxoRows, row.vtxoId)}
                {' · '}
                {barkEmergencyExitStateLabel(row.state)}
              </span>
              {row.cancelable ? (
                <DesignButton
                  type="button"
                  appearance="secondary"
                  data-testid={`bark-emergency-exit-cancel-${row.vtxoId}`}
                  disabled={busyAction != null}
                  onClick={() => onCancel(row.vtxoId)}
                >
                  Cancel
                </DesignButton>
              ) : null}
            </li>
          ))}
        </ul>
      </DesignCardContent>
    </DesignCard>
  )
}

export function BarkEmergencyExitClaimCard({
  destinationAddress,
  busyAction,
  claimEnabled,
  onClaim,
}: {
  destinationAddress: string
  busyAction: string | null
  claimEnabled: boolean
  onClaim: () => void
}) {
  return (
    <DesignCard>
      <DesignCardHeader>
        <DesignCardTitle>Claim</DesignCardTitle>
      </DesignCardHeader>
      <DesignCardContent className="space-y-3">
        <p className="design-type-regular" data-testid="bark-emergency-exit-destination">
          {destinationAddress || 'No receive address'}
        </p>
        <DesignCardDescription>{BARK_EMERGENCY_EXIT_CLAIM_NOTE}</DesignCardDescription>
        <DesignButton
          type="button"
          data-testid="bark-emergency-exit-claim"
          disabled={!claimEnabled || destinationAddress.length === 0 || busyAction != null}
          onClick={onClaim}
        >
          Claim to this address
        </DesignButton>
      </DesignCardContent>
    </DesignCard>
  )
}

function ProceedAutomaticallySwitch({
  proceedAutomatically,
  disabled,
  onProceedAutomaticallyChange,
}: {
  proceedAutomatically: boolean
  disabled: boolean
  onProceedAutomaticallyChange: (enabled: boolean) => void
}) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="space-y-1">
        <p className="design-type-emphasis">Proceed automatically</p>
        <DesignCardDescription>{BARK_EMERGENCY_EXIT_AUTOMATION_NOTE}</DesignCardDescription>
      </div>
      <DesignSwitch
        aria-label="Proceed automatically"
        className="shrink-0"
        data-testid="bark-emergency-exit-proceed-automatically"
        disabled={disabled}
        value={proceedAutomatically ? 'on' : 'off'}
        onValueChange={(next) => {
          const nextEnabled = next === 'on'
          if (nextEnabled !== proceedAutomatically) {
            onProceedAutomaticallyChange(nextEnabled)
          }
        }}
        options={[
          { value: 'off', label: 'Off' },
          { value: 'on', label: 'On' },
        ]}
      />
    </div>
  )
}

function SpendableVtxoRow({
  row,
  checked,
  disabled,
  onToggle,
}: {
  row: BarkVtxoRow
  checked: boolean
  disabled: boolean
  onToggle: () => void
}) {
  return (
    <li>
      <label className="design-type-regular flex items-center gap-2">
        <DesignCheckbox
          data-testid={`bark-emergency-exit-vtxo-${row.id}`}
          checked={checked}
          disabled={disabled}
          onChange={onToggle}
        />
        <span className="design-type-addresses">{row.id}</span>
        <span>{formatSats(row.amountSats)}</span>
      </label>
    </li>
  )
}
