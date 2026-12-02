import {
  dismissWalletDatabaseAccessFailure,
  reportWalletDatabaseAccessFailure,
} from '@/db/wallet-database-access-failure'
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
    dismissWalletDatabaseAccessFailure()
    if (storageState.walletDatabaseUnreadable || !storageState.isAvailable) {
      storageState.clearWalletDatabaseReadFailure()
    }
    return
  }

  reportWalletDatabaseAccessFailure(introductionCompletionRead.error)
}
