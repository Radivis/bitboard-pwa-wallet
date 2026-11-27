import { useEffect } from 'react'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { SlidersHorizontal } from 'lucide-react'
import { PageHeader } from '@/components/PageHeader'
import { useWalletStore } from '@/stores/walletStore'
import { useFeatureStore } from '@/stores/featureStore'
import { isLightningSupported } from '@/lib/lightning/lightning-utils'
import { WalletManagement } from '@/components/wallet/WalletManagement'
import { SeedPhraseBackup } from '@/components/wallet/SeedPhraseBackup'
import { LightningWallets } from '@/components/wallet/LightningWallets'
import { ArkadePanel } from '@/components/wallet/ArkadePanel'
import { BarkPanel } from '@/components/wallet/BarkPanel'
import { CompletedUnilateralExitNotice } from '@/components/wallet/CompletedUnilateralExitNotice'
import { managementRailCardElementId } from '@/lib/wallet/management-search'
import { DesignCardDescription } from '@/components/design/DesignCard'

export function ManagementPage() {
  const navigate = useNavigate({ from: '/wallet/management' })
  const { openDelete, completedExitTxid, section } = useSearch({ from: '/wallet/management' })

  useEffect(() => {
    if (section == null) return
    document.getElementById(managementRailCardElementId(section))?.scrollIntoView({
      behavior: 'smooth',
      block: 'start',
    })
  }, [section])
  const activeWalletId = useWalletStore((walletState) => walletState.activeWalletId)
  const networkMode = useWalletStore((walletState) => walletState.networkMode)
  const isLightningEnabled = useFeatureStore((featureState) => featureState.isLightningEnabled)
  const isArkadeEnabled = useFeatureStore((featureState) => featureState.isArkadeEnabled)
  const isBarkEnabled = useFeatureStore((featureState) => featureState.isBarkEnabled)
  const showLightningWallets = isLightningEnabled && isLightningSupported(networkMode)
  const showArkadePanel = isArkadeEnabled
  const showBarkPanel = isBarkEnabled

  return (
    <div className="space-y-6">
      <PageHeader title="Management" icon={SlidersHorizontal} />

      {completedExitTxid != null && (
        <CompletedUnilateralExitNotice
          txid={completedExitTxid}
          networkMode={networkMode}
          onDismiss={() => {
            void navigate({
              search: (previous) => ({
                ...previous,
                completedExitTxid: undefined,
              }),
              replace: true,
            })
          }}
        />
      )}

      {activeWalletId ? (
        <>
          <WalletManagement
            deleteWalletAutoOpen={openDelete === true}
            onDeleteWalletAutoOpenConsumed={() =>
              navigate({
                search: (prev) => ({ ...prev, openDelete: undefined }),
                replace: true,
              })
            }
          />
          <SeedPhraseBackup />
          {showArkadePanel && <ArkadePanel />}
          {showBarkPanel && <BarkPanel />}
          {showLightningWallets && <LightningWallets />}
        </>
      ) : (
        <DesignCardDescription>
          Create or import a wallet to manage lock, backup, and multiple wallets.
        </DesignCardDescription>
      )}
    </div>
  )
}
