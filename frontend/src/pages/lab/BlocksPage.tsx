import { useState } from 'react'
import { Blocks } from 'lucide-react'
import { PageHeader } from '@/components/PageHeader'
import { DesignSwitch, type DesignSwitchOption } from '@/components/design/DesignSwitch'
import { LabBlocksCard } from '@/components/lab/Blocks'
import { LabMempoolCard } from '@/components/lab/Mempool'
import { LabPreviousBlocksCard } from '@/components/lab/PreviousBlocks'
import { useLabIndexPageData } from '@/hooks/useLabIndexPageData'

type LabBlocksSection = 'mempool' | 'mined' | 'mine'

const LAB_BLOCKS_SECTION_OPTIONS: readonly DesignSwitchOption<LabBlocksSection>[] = [
  { value: 'mempool', label: 'Mempool' },
  { value: 'mined', label: 'Mined Blocks' },
  { value: 'mine', label: 'Mine' },
]

export function BlocksPage() {
  const labPageData = useLabIndexPageData()
  const [section, setSection] = useState<LabBlocksSection>('mempool')

  return (
    <>
      <PageHeader title="Blocks" icon={Blocks} variant="area" />

      <DesignSwitch
        aria-label="Block tools"
        value={section}
        onValueChange={setSection}
        options={LAB_BLOCKS_SECTION_OPTIONS}
        wrap
      />

      {section === 'mempool' ? (
        <LabMempoolCard mempool={labPageData.mempool} wallets={labPageData.wallets} />
      ) : null}

      {section === 'mined' ? (
        <LabPreviousBlocksCard
          blocks={labPageData.blocks}
          mineOperations={labPageData.mineOperations}
          txDetails={labPageData.txDetails}
          entities={labPageData.entities}
          wallets={labPageData.wallets}
        />
      ) : null}

      {section === 'mine' ? (
        <LabBlocksCard
          blockCount={labPageData.blockCount}
          mineCount={labPageData.mineCount}
          setMineCount={labPageData.setMineCount}
          ownerType={labPageData.ownerType}
          setOwnerType={labPageData.setOwnerType}
          entities={labPageData.entities}
          selectedLabEntityId={labPageData.selectedLabEntityId}
          setSelectedLabEntityId={labPageData.setSelectedLabEntityId}
          mining={labPageData.mining}
          onMine={labPageData.onMine}
          walletStatus={labPageData.walletStatus}
          currentAddress={labPageData.currentAddress}
          activeWallet={labPageData.activeWallet}
        />
      ) : null}
    </>
  )
}
