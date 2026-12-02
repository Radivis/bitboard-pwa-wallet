import { useShallow } from 'zustand/react/shallow'
import { DesignBanner } from '@/components/design/DesignBanner'
import { sanitizeErrorMessageForUi } from '@/lib/shared/sanitize-error-for-ui'
import { useSecureStorageAvailabilityStore } from '@/stores/secureStorageAvailabilityStore'

/**
 * Shown when OPFS-backed SQLite cannot be initialized, or a later database read fails.
 * The app does not fall back to IndexedDB.
 */
export function SecureStorageUnavailableBanner() {
  const { isAvailable, lastErrorMessage, opfsLikelyUnsupported, walletDatabaseUnreadable } =
    useSecureStorageAvailabilityStore(
      useShallow((secureStorageAvailabilityState) => ({
        isAvailable: secureStorageAvailabilityState.isAvailable,
        lastErrorMessage: secureStorageAvailabilityState.lastErrorMessage,
        opfsLikelyUnsupported: secureStorageAvailabilityState.opfsLikelyUnsupported,
        walletDatabaseUnreadable: secureStorageAvailabilityState.walletDatabaseUnreadable,
      })),
    )

  if (isAvailable && !walletDatabaseUnreadable) {
    return null
  }

  const title = secureStorageFailureTitle({
    opfsLikelyUnsupported,
    walletDatabaseUnreadable,
  })
  const body = secureStorageFailureBody({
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
          <p className="design-type-addresses break-words" data-testid="secure-storage-error-detail">
            {sanitizeErrorMessageForUi(lastErrorMessage)}
          </p>
        ) : null
      }
    />
  )
}

export const WALLET_DATABASE_UNREADABLE_TITLE = 'Unable to read from wallet database in OPFS'

function secureStorageFailureTitle(failure: {
  opfsLikelyUnsupported: boolean
  walletDatabaseUnreadable: boolean
}): string {
  if (failure.walletDatabaseUnreadable) return WALLET_DATABASE_UNREADABLE_TITLE
  if (failure.opfsLikelyUnsupported) return 'Secure storage is not available'
  return 'Secure storage could not be opened'
}

function secureStorageFailureBody(failure: {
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
