import { DesignBanner } from '@/components/design/DesignBanner'
import { sanitizeErrorMessageForUi } from '@/lib/shared/sanitize-error-for-ui'
import {
  visibleSqliteStorageFailure,
  type VisibleSqliteStorageFailure,
} from '@/stores/sqliteStorageAvailability'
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

  const { title, body, showSecurityLink } = sqliteStorageFailureCopy(failure)

  return (
    <DesignBanner
      role="alert"
      status="error"
      className="mx-4 mt-4"
      title={title}
      description={body}
      primaryAction={
        showSecurityLink
          ? {
              label: 'Open Security settings',
              to: '/settings/security',
            }
          : undefined
      }
      optionalContent={
        failure.lastErrorMessage ? (
          <p className="design-type-addresses break-words" data-testid="sqlite-storage-error-detail">
            {sanitizeErrorMessageForUi(failure.lastErrorMessage)}
          </p>
        ) : null
      }
    />
  )
}

export const WALLET_DATABASE_UNREADABLE_TITLE = 'Unable to read from wallet database in OPFS'

interface SqliteStorageFailureCopy {
  title: string
  body: string
  showSecurityLink: boolean
}

function sqliteStorageFailureCopy(failure: VisibleSqliteStorageFailure): SqliteStorageFailureCopy {
  switch (failure.kind) {
    case 'unreadable':
      return {
        title: WALLET_DATABASE_UNREADABLE_TITLE,
        body: 'The wallet database file is in OPFS, but the app could not use it. If this keeps happening, open Settings → Security and choose Delete all app data. Restoring a wallet after that requires its seed phrase.',
        showSecurityLink: true,
      }
    case 'opfsUnsupported':
      return {
        title: 'App database is not available',
        body: 'This browser does not appear to support OPFS (Origin Private File System), which this wallet needs to store data safely. Update your browser or use a different one.',
        showSecurityLink: false,
      }
    case 'openFailed':
      return {
        title: 'App database could not be opened',
        body: 'Wallet data may not persist on this device. Try updating your browser or use a supported browser, and avoid relying on local data until storage works.',
        showSecurityLink: false,
      }
    default: {
      const unexpectedFailure: never = failure
      throw new Error(`Unexpected SqliteStorage failure: ${JSON.stringify(unexpectedFailure)}`)
    }
  }
}
