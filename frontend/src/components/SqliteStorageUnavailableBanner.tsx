import { DesignBanner } from '@/components/design/DesignBanner'
import { sanitizeErrorMessageForUi } from '@/lib/shared/sanitize-error-for-ui'
import { visibleSqliteStorageFailure } from '@/stores/sqliteStorageAvailability'
import { useSqliteStorageAvailabilityStore } from '@/stores/sqliteStorageAvailabilityStore'

/**
 * Shown when OPFS-backed SQLite cannot be initialized, or a later database read fails.
 * The app does not fall back to IndexedDB.
 */
export function SqliteStorageUnavailableBanner() {
  const availability = useSqliteStorageAvailabilityStore(
    (sqliteStorageAvailabilityState) => sqliteStorageAvailabilityState.availability,
  )
  const failure = visibleSqliteStorageFailure(availability)
  if (failure == null) return null

  const { lastErrorMessage, opfsLikelyUnsupported, walletDatabaseUnreadable } = failure

  const title = sqliteStorageFailureTitle({
    opfsLikelyUnsupported,
    walletDatabaseUnreadable,
  })
  const body = sqliteStorageFailureBody({
    opfsLikelyUnsupported,
    walletDatabaseUnreadable,
  })

  return (
    <DesignBanner
      role="alert"
      status="error"
      className="mx-4 mt-4"
      title={title}
      description={body}
      primaryAction={
        walletDatabaseUnreadable
          ? {
              label: 'Open Security settings',
              to: '/settings/security',
            }
          : undefined
      }
      optionalContent={
        lastErrorMessage ? (
          <p className="design-type-addresses break-words" data-testid="sqlite-storage-error-detail">
            {sanitizeErrorMessageForUi(lastErrorMessage)}
          </p>
        ) : null
      }
    />
  )
}

export const WALLET_DATABASE_UNREADABLE_TITLE = 'Unable to read from wallet database in OPFS'

function sqliteStorageFailureTitle(failure: {
  opfsLikelyUnsupported: boolean
  walletDatabaseUnreadable: boolean
}): string {
  if (failure.walletDatabaseUnreadable) return WALLET_DATABASE_UNREADABLE_TITLE
  if (failure.opfsLikelyUnsupported) return 'App database is not available'
  return 'App database could not be opened'
}

function sqliteStorageFailureBody(failure: {
  opfsLikelyUnsupported: boolean
  walletDatabaseUnreadable: boolean
}): string {
  if (failure.walletDatabaseUnreadable) {
    return 'The wallet database file is in OPFS, but the app could not use it. If this keeps happening, open Settings → Security and choose Delete all app data. Restoring a wallet after that requires its seed phrase.'
  }
  if (failure.opfsLikelyUnsupported) {
    return 'This browser does not appear to support OPFS (Origin Private File System), which this wallet needs to store data safely. Update your browser or use a different one.'
  }
  return 'Wallet data may not persist on this device. Try updating your browser or use a supported browser, and avoid relying on local data until storage works.'
}
