import { useCallback, useEffect, useState } from 'react'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowLeft, Hammer } from 'lucide-react'
import { DesignButton } from '@/components/design/DesignButton'
import { PageHeader } from '@/components/PageHeader'
import {
  LabBlockHeaderCard,
  LabBlockMetadataCard,
  LabBlockTransactionsCard,
} from '@/components/lab/BlockDetailsCards'
import { useWallets } from '@/db/hooks'
import { useLabIndexPageData } from '@/hooks/useLabIndexPageData'
import { selectCommittedAddressType, useWalletStore } from '@/stores/walletStore'
import { LabOwnerType } from '@/lib/lab/lab-owner-type'
import { labOpGetCurrentBlockTemplate } from '@/lib/lab/lab-worker-operations'
import type { LabBlockDetails } from '@/workers/lab-api'
import { DesignCardDescription } from '@/components/design/DesignCard'

export const Route = createFileRoute('/lab/block/current')({
  component: LabCurrentBlockPage,
})

function LabCurrentBlockPage() {
  const [block, setBlock] = useState<LabBlockDetails | null | undefined>(undefined)
  const { data: wallets = [] } = useWallets()
  const activeWalletId = useWalletStore((walletState) => walletState.activeWalletId)
  const currentAddress = useWalletStore((walletState) => walletState.currentAddress)
  const labAddressType = useWalletStore(selectCommittedAddressType)
  const labPageData = useLabIndexPageData()

  const loadCurrentBlockTemplate = useCallback(async () => {
    try {
      const details = await labOpGetCurrentBlockTemplate({
        ownerType: labPageData.ownerType,
        targetAddress: '',
        ownerLabEntityId:
          labPageData.ownerType === LabOwnerType.LabEntity
            ? labPageData.selectedLabEntityId ?? undefined
            : undefined,
        ownerWalletId: activeWalletId ?? undefined,
        walletCurrentAddress: currentAddress,
        labAddressType,
      })
      setBlock(details)
    } catch {
      setBlock(null)
    }
  }, [
    labPageData.ownerType,
    labPageData.selectedLabEntityId,
    activeWalletId,
    currentAddress,
    labAddressType,
  ])

  useEffect(() => {
    void loadCurrentBlockTemplate()
  }, [loadCurrentBlockTemplate])

  if (block === undefined) {
    return <DesignCardDescription>Loading current block template...</DesignCardDescription>
  }

  if (block === null) {
    return (
      <div className="space-y-4">
        <DesignCardDescription>Could not build current block template.</DesignCardDescription>
        <Link to="/lab/blocks" preload={false}>
          <DesignButton appearance="secondary" icon={<ArrowLeft aria-hidden />}>
            Back to blocks
          </DesignButton>
        </Link>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2">
        <Link to="/lab/blocks" preload={false}>
          <DesignButton appearance="tertiary" className="h-12 w-12 px-0" aria-label="Back to blocks" icon={<ArrowLeft aria-hidden />} />
        </Link>
        <PageHeader title="Current block template" icon={Hammer} />
      </div>

      <LabBlockHeaderCard block={block} />
      <LabBlockMetadataCard block={block} wallets={wallets} />
      <LabBlockTransactionsCard block={block} wallets={wallets} />
    </div>
  )
}
