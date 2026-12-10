import { useCallback, useEffect, useState } from 'react'
import { RefreshCw, Timer } from 'lucide-react'
import { toast } from 'sonner'
import type { DashboardRailId } from '@/components/wallet/RailSyncControl'
import { InfomodeWrapper } from '@/components/infomode/InfomodeWrapper'
import {
  DesignCard,
  DesignCardContent,
  DesignCardDescription,
  DesignCardHeader,
  DesignCardTitle,
} from '@/components/design/DesignCard'
import { DesignInput } from '@/components/design/DesignInput'
import { DesignSwitch, type DesignSwitchOption } from '@/components/design/DesignSwitch'
import { Label } from '@/components/ui/label'
import { useFeatureStore } from '@/stores/featureStore'
import {
  clampIntervalSeconds,
  usePeriodicSyncStore,
} from '@/stores/periodicSyncStore'
import {
  DEFAULT_PERIODIC_SYNC_INTERVAL_SECONDS,
  MAX_PERIODIC_SYNC_INTERVAL_SECONDS,
  MIN_PERIODIC_SYNC_INTERVAL_SECONDS,
} from '@/lib/wallet/periodic-sync/periodic-sync-constants'

type PeriodicSyncValue = 'disabled' | 'enabled'

const PERIODIC_SYNC_OPTIONS: readonly DesignSwitchOption<PeriodicSyncValue>[] = [
  { value: 'disabled', label: 'disabled' },
  { value: 'enabled', label: 'enabled' },
]

const RAIL_LABELS: Record<DashboardRailId, string> = {
  onchain: 'On-chain',
  lightning: 'Lightning',
  arkade: 'Arkade',
  bark: 'Bark',
}

function PeriodicSyncRailRow({ rail }: { rail: DashboardRailId }) {
  const isEnabled = usePeriodicSyncStore((state) => state.rails[rail].isEnabled)
  const intervalSeconds = usePeriodicSyncStore(
    (state) => state.rails[rail].intervalSeconds,
  )
  const setRailPeriodicSyncEnabled = usePeriodicSyncStore(
    (state) => state.setRailPeriodicSyncEnabled,
  )
  const setRailPeriodicSyncIntervalSeconds = usePeriodicSyncStore(
    (state) => state.setRailPeriodicSyncIntervalSeconds,
  )

  const [editIntervalSeconds, setEditIntervalSeconds] = useState(String(intervalSeconds))

  useEffect(() => {
    setEditIntervalSeconds(String(intervalSeconds))
  }, [intervalSeconds])

  const commitInterval = useCallback(() => {
    const parsed = Number.parseInt(editIntervalSeconds, 10)
    if (!Number.isFinite(parsed)) {
      toast.error(
        `Enter a whole number between ${MIN_PERIODIC_SYNC_INTERVAL_SECONDS} and ${MAX_PERIODIC_SYNC_INTERVAL_SECONDS} seconds.`,
      )
      setEditIntervalSeconds(String(intervalSeconds))
      return
    }
    const clamped = clampIntervalSeconds(parsed)
    if (clamped !== parsed) {
      toast.info(
        `Interval adjusted to ${clamped} seconds (allowed range ${MIN_PERIODIC_SYNC_INTERVAL_SECONDS}–${MAX_PERIODIC_SYNC_INTERVAL_SECONDS}).`,
      )
    }
    setRailPeriodicSyncIntervalSeconds(rail, clamped)
    setEditIntervalSeconds(String(clamped))
  }, [editIntervalSeconds, intervalSeconds, rail, setRailPeriodicSyncIntervalSeconds])

  const inputId = `periodic-sync-interval-${rail}`

  return (
    <DesignCard
      elevation={2}
      className="flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
      data-testid={`periodic-sync-row-${rail}`}
    >
      <span className="design-type-emphasis">{RAIL_LABELS[rail]}</span>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
        <div className="flex items-center gap-2">
          <Label htmlFor={inputId} className="sr-only">
            {RAIL_LABELS[rail]} polling interval in seconds
          </Label>
          <DesignInput
            id={inputId}
            type="number"
            leadingIcon={Timer}
            min={MIN_PERIODIC_SYNC_INTERVAL_SECONDS}
            max={MAX_PERIODIC_SYNC_INTERVAL_SECONDS}
            value={editIntervalSeconds}
            resetTo={String(DEFAULT_PERIODIC_SYNC_INTERVAL_SECONDS)}
            onChange={(event) => setEditIntervalSeconds(event.target.value)}
            onReset={() => {
              setRailPeriodicSyncIntervalSeconds(rail, DEFAULT_PERIODIC_SYNC_INTERVAL_SECONDS)
              setEditIntervalSeconds(String(DEFAULT_PERIODIC_SYNC_INTERVAL_SECONDS))
            }}
            onBlur={() => commitInterval()}
            className="w-28"
            aria-label={`${RAIL_LABELS[rail]} polling interval in seconds`}
          />
          <DesignCardDescription>seconds</DesignCardDescription>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
          <span className="design-type-regular text-[var(--design-text-card-description)]">
            periodic sync
          </span>
          <DesignSwitch
            aria-label={`${RAIL_LABELS[rail]} periodic sync`}
            value={isEnabled ? 'enabled' : 'disabled'}
            options={PERIODIC_SYNC_OPTIONS}
            onValueChange={(next) => {
              const nextEnabled = next === 'enabled'
              if (nextEnabled !== isEnabled) {
                setRailPeriodicSyncEnabled(rail, nextEnabled)
              }
            }}
          />
        </div>
      </div>
    </DesignCard>
  )
}

export function PeriodicSyncSettings() {
  const isLightningEnabled = useFeatureStore((state) => state.isLightningEnabled)
  const isArkadeEnabled = useFeatureStore((state) => state.isArkadeEnabled)
  const isBarkEnabled = useFeatureStore((state) => state.isBarkEnabled)

  const visibleRails: DashboardRailId[] = ['onchain']
  if (isLightningEnabled) {
    visibleRails.push('lightning')
  }
  if (isArkadeEnabled) {
    visibleRails.push('arkade')
  }
  if (isBarkEnabled) {
    visibleRails.push('bark')
  }

  return (
    <InfomodeWrapper
      infoId="settings-periodic-sync-card"
      infoTitle="Periodic sync"
      infoText="When enabled under Features, each rail can poll its provider on a timer while the wallet is loaded and this browser tab is visible. Hydration after unlock and manual sync always run regardless. Turn off per-rail polling here if you prefer fewer background network requests."
      className="rounded-xl"
    >
      <DesignCard>
        <DesignCardHeader>
          <DesignCardTitle>
            <RefreshCw className="h-5 w-5" />
            Periodic sync
          </DesignCardTitle>
          <DesignCardDescription>
            Control background polling per rail. Default interval is 300 seconds when
            the feature is first enabled.
          </DesignCardDescription>
        </DesignCardHeader>
        <DesignCardContent className="gap-3">
          {visibleRails.map((rail) => (
            <PeriodicSyncRailRow key={rail} rail={rail} />
          ))}
        </DesignCardContent>
      </DesignCard>
    </InfomodeWrapper>
  )
}
