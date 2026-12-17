import { Link } from '@tanstack/react-router'
import { Helicopter, List } from 'lucide-react'
import { BarkNextRefreshHint } from '@/components/bark/BarkNextRefreshHint'
import { BarkSessionGate } from '@/components/bark/BarkSessionGate'
import { DesignButton } from '@/components/design/DesignButton'
import {
  DesignCard,
  DesignCardContent,
  DesignCardHeader,
  DesignCardTitle,
} from '@/components/design/DesignCard'
import { BarkIcon } from '@/components/icons/BarkIcon'
import { BarkPendingActionBanner } from '@/components/wallet/BarkPendingActionBanner'
import { useBarkLoadLifecycleSnapshot } from '@/hooks/useBarkLoadLifecycleSnapshot'
import { isBarkActiveForNetworkMode } from '@/lib/bark/bark-utils'
import { selectCommittedNetworkMode, useWalletStore } from '@/stores/walletStore'

export function BarkPanel() {
  const networkMode = useWalletStore(selectCommittedNetworkMode)
  const loadSnapshot = useBarkLoadLifecycleSnapshot()
  if (!isBarkActiveForNetworkMode(networkMode)) return null
  if (loadSnapshot.loadPhase === 'not-configured') return null

  return (
    <DesignCard id="management-bark-card" className="scroll-mt-16" data-testid="bark-management-panel">
      <DesignCardHeader>
        <DesignCardTitle>
          <BarkIcon className="h-5 w-5" />
          Bark
        </DesignCardTitle>
      </DesignCardHeader>
      <DesignCardContent className="space-y-3">
        <BarkSessionGate
          loadPhase={loadSnapshot.loadPhase}
          errorMessage={loadSnapshot.errorMessage}
          embedded
        >
          <>
            <BarkNextRefreshHint />
            <BarkPendingActionBanner />
            <div className="flex flex-wrap gap-2">
              <DesignButton type="button" appearance="secondary" asChild>
                <Link to="/wallet/bark/vtxos" data-testid="bark-list-vtxos-link">
                  <List aria-hidden />
                  View VTXOs
                </Link>
              </DesignButton>
              <DesignButton type="button" appearance="tertiary" asChild>
                <Link to="/wallet/bark/emergency-exit" data-testid="bark-emergency-exit-link">
                  <Helicopter aria-hidden />
                  Emergency exit
                </Link>
              </DesignButton>
            </div>
          </>
        </BarkSessionGate>
      </DesignCardContent>
    </DesignCard>
  )
}
