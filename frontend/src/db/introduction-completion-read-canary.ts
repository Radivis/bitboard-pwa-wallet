import { reportWalletDatabaseAccessFailure } from '@/db/wallet-database-access-failure'
import { SqliteStorageAvailabilityEventType } from '@/stores/sqliteStorageAvailability'
import { useSqliteStorageAvailabilityStore } from '@/stores/sqliteStorageAvailabilityStore'

/**
 * The introduction-completion read is the canary for wallet-database reads.
 *
 * `/` already has to read that row. When the read fails, this reports it to the
 * SqliteStorage guard on purpose. The introduction record is the probe, not a
 * special error case of its own.
 *
 * If the wallet SQLite file is already in OPFS, the banner says that file could
 * not be read. If it is absent, the pre-existing SqliteStorage message stays.
 */
export function reportIntroductionCompletionReadCanary(introductionCompletionRead: {
  isPending: boolean
  isError: boolean
  error: unknown
}): void {
  const applySqliteStorageAvailabilityEvent =
    useSqliteStorageAvailabilityStore.getState().applySqliteStorageAvailabilityEvent

  if (introductionCompletionRead.isPending) {
    applySqliteStorageAvailabilityEvent({
      type: SqliteStorageAvailabilityEventType.introductionReadStarted,
    })
    return
  }

  if (!introductionCompletionRead.isError) {
    applySqliteStorageAvailabilityEvent({
      type: SqliteStorageAvailabilityEventType.introductionReadSucceeded,
    })
    return
  }

  reportWalletDatabaseAccessFailure(introductionCompletionRead.error)
}
