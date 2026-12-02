import { assessOpfsLikelyUnsupported } from '@/db/opfs/opfs-capability'
import { opfsRootFileExists } from '@/db/opfs/opfs-root-file'
import { WALLET_SQLITE_OPFS_BASENAME } from '@/db/opfs/opfs-sqlite-database-names'
import { errorMessage } from '@/lib/shared/utils'
import { useSecureStorageAvailabilityStore } from '@/stores/secureStorageAvailabilityStore'

/**
 * Classifies a failed wallet-database read or write.
 *
 * A present SQLite file means the database is there but unusable, so the banner
 * points at Delete all app data. An absent file keeps the pre-existing
 * secure-storage message.
 */
export function dismissWalletDatabaseAccessFailure(): void {
  classificationGeneration += 1
}

export function reportWalletDatabaseAccessFailure(error: unknown): void {
  const lastErrorMessage = databaseAccessFailureDetail(error)
  const storageState = useSecureStorageAvailabilityStore.getState()
  if (
    storageState.walletDatabaseUnreadable &&
    storageState.lastErrorMessage === lastErrorMessage
  ) {
    return
  }
  if (walletDatabaseFileCheck) return

  const generation = classificationGeneration
  walletDatabaseFileCheck = classifyWalletDatabaseAccessFailure(lastErrorMessage, generation).finally(
    () => {
      walletDatabaseFileCheck = null
    },
  )
}

let walletDatabaseFileCheck: Promise<void> | null = null
let classificationGeneration = 0

async function classifyWalletDatabaseAccessFailure(
  lastErrorMessage: string | null,
  generation: number,
): Promise<void> {
  const walletDatabaseFileExists = await walletSqliteFileExists()
  if (generation !== classificationGeneration) return
  const storageState = useSecureStorageAvailabilityStore.getState()

  if (walletDatabaseFileExists) {
    storageState.markWalletDatabaseUnreadable(lastErrorMessage)
    return
  }

  if (!storageState.isAvailable) return

  const opfsLikelyUnsupported = await assessOpfsLikelyUnsupported()
  if (generation !== classificationGeneration) return
  useSecureStorageAvailabilityStore.getState().markUnavailable({
    lastErrorMessage,
    opfsLikelyUnsupported,
  })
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
