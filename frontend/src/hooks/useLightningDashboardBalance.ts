import { useMemo } from 'react'
import { useLightningSyncMetadataQuery } from '@/hooks/useLightningDashboardQueries'
import {
  useLightningLoadLifecycleSnapshot,
  useLightningRailSnapshot,
  useLightningSyncLifecycleSnapshot,
} from '@/hooks/useLightningLifecycleSnapshots'
import { useLightningBalancesForDashboardQuery } from '@/hooks/useLightningMutations'
import { useLightningManualSyncMutation } from '@/hooks/useRailManualSyncMutations'
import {
  hasNetworkConnectedWallet,
  useLightningStore,
} from '@/stores/lightningStore'
import { useFeatureStore } from '@/stores/featureStore'
import { useWalletStore } from '@/stores/walletStore'

export function useIsLightningDashboardBalanceShown(): boolean {
  return useLightningDashboardBalanceModel().shown
}

export function useLightningDashboardBalanceModel() {
  const networkMode = useWalletStore((walletState) => walletState.networkMode)
  const activeWalletId = useWalletStore((walletState) => walletState.activeWalletId)
  const isLightningEnabled = useFeatureStore((featureState) => featureState.isLightningEnabled)
  const connectedLightningWallets = useLightningStore(
    (lightningState) => lightningState.connectedWallets,
  )
  const lightningBalancesQuery = useLightningBalancesForDashboardQuery()
  const lightningRail = useLightningRailSnapshot()
  const lightningLoadSnapshot = useLightningLoadLifecycleSnapshot()
  const lightningSyncSnapshot = useLightningSyncLifecycleSnapshot()
  const lightningSyncMetadataQuery = useLightningSyncMetadataQuery()
  const lightningManualSync = useLightningManualSyncMutation()

  const showLightningBalances =
    isLightningEnabled &&
    networkMode !== 'lab' &&
    hasNetworkConnectedWallet(connectedLightningWallets, activeWalletId, networkMode)

  const isLightningBalancesSectionLoading =
    showLightningBalances &&
    lightningRail.loadPhase !== 'load-error' &&
    (lightningRail.loadPhase !== 'loaded' || lightningBalancesQuery.isLoading)

  const lightningBalanceRows = useMemo(
    () => lightningBalancesQuery.data?.lightningBalanceRows ?? [],
    [lightningBalancesQuery.data?.lightningBalanceRows],
  )
  const showLightningLoadError = lightningLoadSnapshot.loadPhase === 'load-error'
  const showLightningBalancesSection =
    showLightningLoadError ||
    (showLightningBalances &&
      lightningBalancesQuery.isSuccess &&
      lightningBalanceRows.length > 0)

  return {
    shown: isLightningBalancesSectionLoading || showLightningBalancesSection,
    isLightningBalancesSectionLoading,
    showLightningBalancesSection,
    showLightningLoadError,
    lightningTotalSats: lightningBalancesQuery.data?.totalSats ?? 0,
    lightningBalanceRows,
    lightningRail,
    lightningLoadSnapshot,
    lightningSyncSnapshot,
    lightningSyncMetadataQuery,
    lightningManualSync,
  }
}
