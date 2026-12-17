import type { ReactNode } from 'react'
import { RefreshCw } from 'lucide-react'
import { DesignButton } from '@/components/design/DesignButton'
import type { SyncLifecyclePhase } from '@/lib/wallet/lifecycle/rail-lifecycle-types'
import { DesignCardDescription } from '@/components/design/DesignCard'

export type DashboardRailId = 'onchain' | 'lightning' | 'arkade' | 'bark'

const RAIL_SYNC_ERROR_CAPTION_DEFERRED = 'Sync failed — see details below'
const RAIL_SYNC_WARNING_CAPTION_DEFERRED = 'Synced with warnings — see details below'

function formatLastSyncedCaption(lastSyncedAt: Date | string): string {
  const date =
    lastSyncedAt instanceof Date ? lastSyncedAt : new Date(lastSyncedAt)
  return `Last synced: ${date.toLocaleString()}`
}

export type RailSyncControlProps = {
  rail: DashboardRailId
  syncLabel: string
  syncPhase: SyncLifecyclePhase
  lastSyncedAt: Date | string | null
  onSync: () => void
  isSyncPending?: boolean
  /** When false, sync control and caption are hidden (rail not configured). */
  railConfigured?: boolean
  /** Shown in caption when syncPhase is sync-error (unless detail is deferred to a banner). */
  syncErrorMessage?: string | null
  /** When true, caption stays short; full `syncErrorMessage` belongs in `RailSyncErrorBanner`. */
  syncErrorDetailInBanner?: boolean
  /** Shown in caption when operator sync succeeded but left non-blocking warnings. */
  syncWarningMessages?: readonly string[]
  /** When true, caption stays short; the warning text belongs in `RailSyncWarningBanner`. */
  syncWarningDetailInBanner?: boolean
  secondaryAction?: ReactNode
}

export function RailSyncControl({
  rail,
  syncLabel,
  syncPhase,
  lastSyncedAt,
  onSync,
  isSyncPending = false,
  railConfigured = true,
  syncErrorMessage = null,
  syncErrorDetailInBanner = false,
  syncWarningMessages = [],
  syncWarningDetailInBanner = false,
  secondaryAction,
}: RailSyncControlProps) {
  if (!railConfigured) {
    return null
  }

  const isSyncing = syncPhase === 'syncing' || isSyncPending
  const isSyncError = syncPhase === 'sync-error'
  const hasSyncWarning = syncWarningMessages.length > 0 && !isSyncError && !isSyncing
  const lastSyncedIso =
    lastSyncedAt != null
      ? lastSyncedAt instanceof Date
        ? lastSyncedAt.toISOString()
        : new Date(lastSyncedAt).toISOString()
      : undefined

  return (
    <div className="mt-3 flex flex-col items-start gap-1">
      <div className="flex flex-wrap items-center gap-2">
        <DesignButton
          type="button"
          appearance="secondary"
          data-testid={`rail-sync-${rail}`}
          onClick={onSync}
          disabled={isSyncing}
          icon={
            <RefreshCw
              className={isSyncing ? 'animate-spin' : undefined}
              aria-hidden
            />
          }
        >
          {isSyncing ? 'Syncing…' : syncLabel}
        </DesignButton>
        {secondaryAction}
      </div>
      <DesignCardDescription
        className={
          isSyncError || hasSyncWarning ? 'text-amber-700 dark:text-amber-400' : undefined
        }
        data-testid={`rail-sync-${rail}-caption`}
        {...(lastSyncedIso != null
          ? { 'data-rail-last-synced-at': lastSyncedIso }
          : {})}
      >
        {isSyncError
          ? syncErrorDetailInBanner
            ? RAIL_SYNC_ERROR_CAPTION_DEFERRED
            : syncErrorMessage ?? 'Sync failed — use Sync to retry'
          : hasSyncWarning
            ? syncWarningDetailInBanner
              ? RAIL_SYNC_WARNING_CAPTION_DEFERRED
              : syncWarningMessages.join(' ')
            : lastSyncedAt != null
              ? formatLastSyncedCaption(lastSyncedAt)
              : 'Not synced yet'}
      </DesignCardDescription>
    </div>
  )
}
