import { assessOpfsLikelyUnsupported } from '@/db/opfs/opfs-capability'
import { opfsRootFileExists } from '@/db/opfs/opfs-root-file'
import { WALLET_SQLITE_OPFS_BASENAME } from '@/db/opfs/opfs-sqlite-database-names'
import { errorMessage } from '@/lib/shared/utils'
import {
  rememberedUnavailableFailureOf,
  SqliteStorageAvailabilityEventType,
  type WalletDatabaseAccessClassificationEvent,
} from '@/stores/sqliteStorageAvailability'
import { useSqliteStorageAvailabilityStore } from '@/stores/sqliteStorageAvailabilityStore'

/**
 * Classifies a failed wallet-database read or write.
 *
 * A present SQLite file means the database is there but unusable, so the banner
 * points at Delete all app data. A file check that throws is the same outcome:
 * the probe error is logged, and the original failure stays on that banner.
 * An absent file keeps the pre-existing SqliteStorage message.
 *
 * The latest failure report wins. A newer report or an introduction read aborts
 * the signal, and a late result is not applied. The file check itself still
 * runs to completion.
 */
let walletDatabaseAccessCheck: AbortController | null = null

export function cancelWalletDatabaseAccessCheck(): void {
  walletDatabaseAccessCheck?.abort()
  walletDatabaseAccessCheck = null
}

function replaceWalletDatabaseAccessCheck(): AbortSignal {
  cancelWalletDatabaseAccessCheck()
  walletDatabaseAccessCheck = new AbortController()
  return walletDatabaseAccessCheck.signal
}

/** Settles once the classification is applied, or dropped because it was superseded. */
export function reportWalletDatabaseAccessFailure(error: unknown): Promise<void> {
  const lastErrorMessage = databaseAccessFailureDetail(error)
  const availability = useSqliteStorageAvailabilityStore.getState().applySqliteStorageAvailabilityEvent({
    type: SqliteStorageAvailabilityEventType.walletDatabaseAccessFailureReported,
    lastErrorMessage,
  })
  if (availability.phase !== 'classifyingAccessFailure') {
    cancelWalletDatabaseAccessCheck()
    return Promise.resolve()
  }

  const signal = replaceWalletDatabaseAccessCheck()
  return classifyWalletDatabaseAccessFailure(signal, lastErrorMessage)
}

async function classifyWalletDatabaseAccessFailure(
  signal: AbortSignal,
  lastErrorMessage: string | null,
): Promise<void> {
  const walletDatabaseFileProbe = await probeWalletSqliteFile()
  if (signal.aborted) return

  switch (walletDatabaseFileProbe) {
    case 'present':
    case 'failed':
      applyClassification(signal, {
        type: SqliteStorageAvailabilityEventType.accessFailureClassifiedAsUnreadable,
        lastErrorMessage,
      })
      return
    case 'absent':
      await classifyAbsentWalletDatabaseFile(signal, lastErrorMessage)
      return
  }
}

/**
 * The probe already said the file is absent. A startup failure remembered on
 * the in-flight check stays. Otherwise the OPFS support check decides the banner.
 */
async function classifyAbsentWalletDatabaseFile(
  signal: AbortSignal,
  lastErrorMessage: string | null,
): Promise<void> {
  const availability = useSqliteStorageAvailabilityStore.getState().availability
  if (rememberedUnavailableFailureOf(availability) != null) {
    applyClassification(signal, {
      type: SqliteStorageAvailabilityEventType.accessFailureClassifiedAsRememberedUnavailable,
    })
    return
  }

  const opfsLikelyUnsupported = await assessOpfsLikelyUnsupported()
  applyClassification(signal, {
    type: SqliteStorageAvailabilityEventType.accessFailureClassifiedAsUnavailable,
    lastErrorMessage,
    opfsLikelyUnsupported,
  })
}

function applyClassification(
  signal: AbortSignal,
  event: WalletDatabaseAccessClassificationEvent,
): void {
  if (signal.aborted) return
  useSqliteStorageAvailabilityStore.getState().applySqliteStorageAvailabilityEvent(event)
}

type WalletSqliteFileProbe = 'present' | 'absent' | 'failed'

async function probeWalletSqliteFile(): Promise<WalletSqliteFileProbe> {
  try {
    const walletDatabaseFileExists = await opfsRootFileExists(WALLET_SQLITE_OPFS_BASENAME)
    return walletDatabaseFileExists ? 'present' : 'absent'
  } catch (probeError) {
    console.error('Failed to check for the wallet database file in OPFS', probeError)
    return 'failed'
  }
}

function databaseAccessFailureDetail(error: unknown): string | null {
  if (error == null) return null
  const detail = errorMessage(error)
  return detail === '' ? null : detail
}
