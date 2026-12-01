import { assessOpfsLikelyUnsupported } from '@/db/opfs/opfs-capability'
import { opfsRootFileExists } from '@/db/opfs/opfs-root-file'
import { WALLET_SQLITE_OPFS_BASENAME } from '@/db/opfs/opfs-sqlite-database-names'
import { errorMessage } from '@/lib/shared/utils'
import { useSecureStorageAvailabilityStore } from '@/stores/secureStorageAvailabilityStore'

/**
 * The introduction-completion read is the canary for wallet-database reads.
 *
 * `/` already has to read that row. When the read fails, this reports it to the
 * secure-storage guard on purpose. The introduction record is the probe, not a
 * special error case of its own.
 *
 * If the wallet SQLite file is already in OPFS, the banner says that file could
 * not be read. If it is absent, the pre-existing secure-storage message stays.
 */
export function reportIntroductionCompletionReadCanary(introductionCompletionRead: {
  isPending: boolean
  isError: boolean
  error: unknown
}): void {
  if (introductionCompletionRead.isPending) return

  const storageState = useSecureStorageAvailabilityStore.getState()
  if (!introductionCompletionRead.isError) {
    walletDatabaseFileCheck = null
    if (storageState.walletDatabaseUnreadable || !storageState.isAvailable) {
      storageState.clearWalletDatabaseReadFailure()
    }
    return
  }

  const lastErrorMessage = databaseReadFailureDetail(introductionCompletionRead.error)
  if (
    storageState.walletDatabaseUnreadable &&
    storageState.lastErrorMessage === lastErrorMessage
  ) {
    return
  }
  if (walletDatabaseFileCheck) return

  walletDatabaseFileCheck = classifyFailedCanaryRead(lastErrorMessage).finally(() => {
    walletDatabaseFileCheck = null
  })
}

let walletDatabaseFileCheck: Promise<void> | null = null

async function classifyFailedCanaryRead(lastErrorMessage: string | null): Promise<void> {
  const walletDatabaseFileExists = await walletSqliteFileExists()
  const storageState = useSecureStorageAvailabilityStore.getState()

  if (walletDatabaseFileExists) {
    storageState.markWalletDatabaseUnreadable(lastErrorMessage)
    return
  }

  if (!storageState.isAvailable) return

  const opfsLikelyUnsupported = await assessOpfsLikelyUnsupported()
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

function databaseReadFailureDetail(error: unknown): string | null {
  if (error == null) return null
  const detail = errorMessage(error)
  return detail === '' ? null : detail
}
