import { Outlet, useLocation } from '@tanstack/react-router'
import { WalletUnlockOrNearZeroLoading } from '@/components/WalletUnlockOrNearZeroLoading'
import { pathnameIsWalletSetupRoute } from '@/lib/shared/pathname-is-wallet-route'
import { useWalletStore } from '@/stores/walletStore'
import { walletIsUnlockedOrSyncing } from '@/lib/wallet/wallet-unlocked-status'

/**
 * Wallet-UI operation: blocks `/wallet/*` until the active wallet is unlocked or
 * bootstrapping. `/wallet/setup` stays open so a first wallet can be created
 * before any wallet is unlocked. Settings and Lab use {@link useRequireUnlockedWallet}
 * for other operations that need WASM or secrets.
 */
export function WalletRouteSecretsGate() {
  const { pathname } = useLocation()
  const activeWalletId = useWalletStore((walletState) => walletState.activeWalletId)
  const walletStatus = useWalletStore((walletState) => walletState.walletStatus)

  if (
    !pathnameIsWalletSetupRoute(pathname) &&
    activeWalletId != null &&
    !walletIsUnlockedOrSyncing(walletStatus)
  ) {
    return <WalletUnlockOrNearZeroLoading />
  }

  return <Outlet />
}
