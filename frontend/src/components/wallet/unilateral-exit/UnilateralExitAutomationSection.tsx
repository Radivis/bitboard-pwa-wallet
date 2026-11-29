import { DesignSwitch } from '@/components/design/DesignSwitch'
import { AutomatedFeeCapControls } from '@/components/wallet/AutomatedFeeCapControls'
import type { SendFeePresetLabel } from '@/lib/esplora/esplora-fee-estimates'
import { AUTOMATIC_PROCEEDING_FEE_CAP_EXCEEDED_LABEL } from '@/lib/onchain/automated-step-fee-rate'
import type { UnilateralExitAutomationPausedReason } from '@/lib/wallet/lifecycle/unilateral-exit-automation-types'
import {
  DesignCard,
  DesignCardContent,
  DesignCardDescription,
  DesignCardHeader,
  DesignCardTitle,
} from '@/components/design/DesignCard'


const PAUSED_REASON_LABELS: Record<UnilateralExitAutomationPausedReason, string> = {
  feeCapExceeded: AUTOMATIC_PROCEEDING_FEE_CAP_EXCEEDED_LABEL,
  bumperInsufficient: 'Automatic proceeding paused: insufficient bumper balance.',
  error: 'Automatic proceeding paused due to an error.',
  userDisabled: 'Automatic proceeding is off.',
}

export function UnilateralExitAutomationSection(props: {
  proceedAutomatically: boolean
  feePresetLabel: SendFeePresetLabel
  maxFeeRateSatPerVb: number
  presetSatPerVbByLabel: Record<SendFeePresetLabel, number>
  feeEstimatesRefreshing: boolean
  isPending: boolean
  pausedReason?: UnilateralExitAutomationPausedReason
  lastErrorMessage?: string
  onProceedAutomaticallyChange: (enabled: boolean) => void
  onFeePresetChange: (preset: SendFeePresetLabel, rateSatPerVb: number) => void
  onMaxFeeRateChange: (maxFeeRateSatPerVb: number) => void
}) {
  const {
    proceedAutomatically,
    feePresetLabel,
    maxFeeRateSatPerVb,
    presetSatPerVbByLabel,
    feeEstimatesRefreshing,
    isPending,
    pausedReason,
    lastErrorMessage,
    onProceedAutomaticallyChange,
    onFeePresetChange,
    onMaxFeeRateChange,
  } = props

  return (
    <DesignCard
      className="md:col-span-2 xl:col-span-3"
      data-testid="unilateral-exit-automation-section"
    >
      <DesignCardHeader className={proceedAutomatically ? undefined : 'pb-6'}>
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <DesignCardTitle>Proceed automatically</DesignCardTitle>
            <DesignCardDescription>
              Uses the selected fee rate degree (low, medium, or high) for each step. Automatic
              proceeding requires the app to be unlocked and this wallet to be selected. This process
              cannot be delegated.
            </DesignCardDescription>
          </div>
          <DesignSwitch
            aria-label="Proceed automatically"
            className="shrink-0"
            data-testid="unilateral-exit-proceed-automatically"
            disabled={isPending}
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
      </DesignCardHeader>

      {proceedAutomatically ? (
        <DesignCardContent className="space-y-4">
          <AutomatedFeeCapControls
            warningTestId="unilateral-exit-max-fee-warning"
            maxFeeInputId="unilateral-exit-max-fee-rate"
            maxFeeTestId="unilateral-exit-max-fee-rate"
            maxFeeRateSatPerVb={maxFeeRateSatPerVb}
            onMaxFeeRateChange={onMaxFeeRateChange}
            feePresetSelection={feePresetLabel}
            presetSatPerVbByLabel={presetSatPerVbByLabel}
            feeEstimatesRefreshing={feeEstimatesRefreshing}
            isPending={isPending}
            onSelectPreset={onFeePresetChange}
          />
          {pausedReason != null ? (
            <p className="design-type-regular text-amber-700 dark:text-amber-400" data-testid="unilateral-exit-automation-paused">
              {PAUSED_REASON_LABELS[pausedReason]}
              {lastErrorMessage != null ? ` ${lastErrorMessage}` : ''}
            </p>
          ) : null}
        </DesignCardContent>
      ) : null}
    </DesignCard>
  )
}
