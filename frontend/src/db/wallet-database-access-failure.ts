import { assessOpfsLikelyUnsupported } from '@/db/opfs/opfs-capability'
import { opfsRootFileExists } from '@/db/opfs/opfs-root-file'
import { WALLET_SQLITE_OPFS_BASENAME } from '@/db/opfs/opfs-sqlite-database-names'
import { errorMessage } from '@/lib/shared/utils'
import {
  isCurrentWalletDatabaseAccessClassification,
  SqliteStorageAvailabilityEventType,
  type SqliteStorageAvailability,
  type WalletDatabaseAccessClassification,
  type WalletDatabaseAccessClassificationEvent,
} from '@/stores/sqliteStorageAvailability'
import { useSqliteStorageAvailabilityStore } from '@/stores/sqliteStorageAvailabilityStore'

/**
 * Classifies a failed wallet-database read or write.
 *
 * A present SQLite file means the database is there but unusable, so the banner
 * points at Delete all app data. An absent file keeps the pre-existing
 * SqliteStorage message.
 * The result is applied only while its classification object is still the one
 * in the store. A newer introduction read replaces that object.
 */
export function reportWalletDatabaseAccessFailure(error: unknown): void {
  const lastErrorMessage = databaseAccessFailureDetail(error)
  const store = useSqliteStorageAvailabilityStore.getState()
  const previousAvailability = store.availability
  const availability = store.applySqliteStorageAvailabilityEvent({
    type: SqliteStorageAvailabilityEventType.walletDatabaseAccessFailureReported,
    lastErrorMessage,
  })
  if (availability === previousAvailability || availability.phase !== 'classifyingAccessFailure') {
    return
  }

  void classifyWalletDatabaseAccessFailure(lastErrorMessage, availability.classification)
}

async function classifyWalletDatabaseAccessFailure(
  lastErrorMessage: string | null,
  classification: WalletDatabaseAccessClassification,
): Promise<void> {
  const walletDatabaseFileExists = await walletSqliteFileExists()
  const availability = useSqliteStorageAvailabilityStore.getState().availability
  if (!isCurrentWalletDatabaseAccessClassification(availability, classification)) return

  if (walletDatabaseFileExists) {
    applyClassification(classification, {
      type: SqliteStorageAvailabilityEventType.walletDatabaseMarkedUnreadable,
      lastErrorMessage,
    })
    return
  }

  if (walletDatabaseFileIsMissingWhileStorageIsUnavailable(availability)) {
    applyClassification(classification, {
      type: SqliteStorageAvailabilityEventType.walletDatabaseFileMissingWhileStorageUnavailable,
    })
    return
  }

  const opfsLikelyUnsupported = await assessOpfsLikelyUnsupported()
  applyClassification(classification, {
    type: SqliteStorageAvailabilityEventType.walletDatabaseAccessClassifiedAsUnavailable,
    lastErrorMessage,
    opfsLikelyUnsupported,
  })
}

function applyClassification(
  classification: WalletDatabaseAccessClassification,
  event: WalletDatabaseAccessClassificationEvent,
): void {
  useSqliteStorageAvailabilityStore
    .getState()
    .applyCurrentWalletDatabaseAccessClassification(classification, event)
}

function walletDatabaseFileIsMissingWhileStorageIsUnavailable(
  availability: SqliteStorageAvailability,
): boolean {
  return (
    availability.phase === 'classifyingAccessFailure' &&
    availability.rememberedFailure?.kind === 'unavailable'
  )
}

async function walletSqliteFileExists(): Promise<boolean> {
  try {
    return await opfsRootFileExists(WALLET_SQLITE_OPFS_BASENAME)
  } catch {
    return false
  }
}

function databaseAccessFailureDetail(error: unknown): string | null {
  if (error == null) return null
  const detail = errorMessage(error)
  return detail === '' ? null : detail
}
