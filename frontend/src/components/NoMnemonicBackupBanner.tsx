/* eslint-disable react-refresh/only-export-components -- banner exports supporting props type with the component */
import { useState, useEffect, useLayoutEffect } from 'react'
import { useLocation } from '@tanstack/react-router'
import { DesignBanner } from '@/components/design/DesignBanner'
import { useWalletNoMnemonicBackupFlag } from '@/db/hooks'
import { useWalletStore } from '@/stores/walletStore'
import { pathnameIsWalletSetupRoute } from '@/lib/shared/pathname-is-wallet-route'
import { walletIsUnlockedOrSyncing } from '@/lib/wallet/wallet-unlocked-status'
import {
  readBrowserStorageMigratingLegacyKey,
  removeBrowserStorageKeyAndLegacy,
} from '@/lib/shared/migrate-browser-storage-key'

const NO_MNEMONIC_BACKUP_BANNER_DISMISS_KEY_PREFIX =
  'bitcoin-codex_no_mnemonic_backup_banner_dismissed'
const LEGACY_NO_MNEMONIC_BACKUP_BANNER_DISMISS_KEY_PREFIX =
  'bitboard_no_mnemonic_backup_banner_dismissed'

export function noMnemonicBackupBannerSessionDismissKey(walletId: number): string {
  return `${NO_MNEMONIC_BACKUP_BANNER_DISMISS_KEY_PREFIX}:${walletId}`
}

function legacyNoMnemonicBackupBannerSessionDismissKey(walletId: number): string {
  return `${LEGACY_NO_MNEMONIC_BACKUP_BANNER_DISMISS_KEY_PREFIX}:${walletId}`
}

function readDismissedForWallet(walletId: number | null): boolean {
  if (walletId === null || typeof sessionStorage === 'undefined') return false
  return (
    readBrowserStorageMigratingLegacyKey(
      sessionStorage,
      noMnemonicBackupBannerSessionDismissKey(walletId),
      legacyNoMnemonicBackupBannerSessionDismissKey(walletId),
    ) === '1'
  )
}

/**
 * Warning when the active wallet was created with "skip backup"; urges backing up the seed phrase from Management.
 */
export function NoMnemonicBackupBanner() {
  const location = useLocation()
  const activeWalletId = useWalletStore((walletState) => walletState.activeWalletId)
  const walletStatus = useWalletStore((walletState) => walletState.walletStatus)
  const { data: noBackupFlagActive = false } = useWalletNoMnemonicBackupFlag(
    activeWalletId,
  )
  const [dismissed, setDismissed] = useState(false)

  useEffect(() => {
    setDismissed(readDismissedForWallet(activeWalletId))
  }, [activeWalletId])

  useLayoutEffect(() => {
    if (location.pathname !== '/wallet/receive') return
    if (activeWalletId === null || typeof sessionStorage === 'undefined') return
    removeBrowserStorageKeyAndLegacy(
      sessionStorage,
      noMnemonicBackupBannerSessionDismissKey(activeWalletId),
      legacyNoMnemonicBackupBannerSessionDismissKey(activeWalletId),
    )
    setDismissed(false)
  }, [location.pathname, activeWalletId])

  if (pathnameIsWalletSetupRoute(location.pathname)) {
    return null
  }

  if (
    !noBackupFlagActive ||
    !walletIsUnlockedOrSyncing(walletStatus) ||
    activeWalletId === null
  ) {
    return null
  }

  if (dismissed) {
    return null
  }

  const handleDismissLater = () => {
    sessionStorage.setItem(
      noMnemonicBackupBannerSessionDismissKey(activeWalletId),
      '1',
    )
    setDismissed(true)
  }

  return (
    <DesignBanner
      role="alert"
      status="risk"
      className="mx-4 mt-4"
      title="Seed phrase not backed up for this wallet"
      description="Open Wallet → Management and reveal your seed phrase in a private place, then write it down and store it safely. Until you do, permanent loss of funds is a serious risk if you lose this device or your app password."
      primaryAction={{
        label: 'Back up seed phrase now',
        to: '/wallet/management',
      }}
      secondaryAction={{
        label: 'Remind me later',
        onClick: handleDismissLater,
      }}
    />
  )
}
