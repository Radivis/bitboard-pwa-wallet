import {
  cancelWalletDatabaseAccessCheck,
  reportWalletDatabaseAccessFailure,
} from '@/db/wallet-database-access-failure'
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
 *
 * A cached result is not a new read. Success is reported only after a fetch
 * finishes on this visit, so a later save failure stays up until that fetch
 * proves the database can be read again.
 */
export function reportIntroductionCompletionReadCanary(introductionCompletionRead: {
  isPending: boolean
  isFetchedAfterMount: boolean
  isError: boolean
  error: unknown
}): void {
  const applySqliteStorageAvailabilityEvent =
    useSqliteStorageAvailabilityStore.getState().applySqliteStorageAvailabilityEvent

  if (introductionCompletionRead.isPending) {
    cancelWalletDatabaseAccessCheck()
    applySqliteStorageAvailabilityEvent({
      type: SqliteStorageAvailabilityEventType.introductionReadStarted,
    })
    return
  }

  if (!introductionCompletionRead.isError) {
    if (!introductionCompletionRead.isFetchedAfterMount) return
    cancelWalletDatabaseAccessCheck()
    applySqliteStorageAvailabilityEvent({
      type: SqliteStorageAvailabilityEventType.introductionReadSucceeded,
    })
    return
  }

  void reportWalletDatabaseAccessFailure(introductionCompletionRead.error)
}

/**
 * Call when `/` unmounts. A read that was still pending would otherwise keep the
 * SqliteStorage banner hidden on every page until the next read on `/`.
 *
 * The window is short: the first attempt plus its one retry, about a second when
 * the database cannot be opened. It is closed anyway because the banner is global.
 * Outside `readingIntroduction` the event does nothing, so a settled read is untouched.
 */
export function abandonIntroductionCompletionReadCanary(): void {
  useSqliteStorageAvailabilityStore.getState().applySqliteStorageAvailabilityEvent({
    type: SqliteStorageAvailabilityEventType.introductionReadAbandoned,
  })
}
