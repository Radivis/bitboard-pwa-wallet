import { useState } from 'react'
import { ArrowLeftRight } from 'lucide-react'
import { PageHeader } from '@/components/PageHeader'
import { DesignSwitch, type DesignSwitchOption } from '@/components/design/DesignSwitch'
import {
  LabManualTransactionCard,
  LabRandomTransactionCard,
} from '@/components/lab/MakeTransaction'
import { DeadLabEntityRecipientModal } from '@/components/lab/DeadLabEntityRecipientModal'
import { DustChangeChoiceModal } from '@/components/wallet/send/DustChangeChoiceModal'
import { LabAddressesCard } from '@/components/lab/Addresses'
import { LabUtxosCard } from '@/components/lab/Utxos'
import { useLabIndexPageData } from '@/hooks/useLabIndexPageData'

type LabTransactionsSection = 'manual' | 'random' | 'addresses' | 'utxos'

const LAB_TRANSACTIONS_SECTION_OPTIONS: readonly DesignSwitchOption<LabTransactionsSection>[] = [
  { value: 'manual', label: 'Manual Tx' },
  { value: 'random', label: 'Random Tx' },
  { value: 'addresses', label: 'Addresses' },
  { value: 'utxos', label: 'UTXOs' },
]

export function TransactionsPage() {
  const labPageData = useLabIndexPageData()
  const [section, setSection] = useState<LabTransactionsSection>('manual')

  return (
    <>
      <PageHeader title="Transactions" icon={ArrowLeftRight} />

      <DesignSwitch
        aria-label="Transaction tools"
        value={section}
        onValueChange={setSection}
        options={LAB_TRANSACTIONS_SECTION_OPTIONS}
        wrap
      />

      <DeadLabEntityRecipientModal
        open={labPageData.deadRecipientModalOpen}
        onOpenChange={(open) => {
          if (!open) labPageData.onCloseDeadRecipientModal()
        }}
        onCancel={labPageData.onCloseDeadRecipientModal}
        entityDisplayName={labPageData.deadRecipientModalDisplayName}
        addressType={labPageData.deadRecipientModalAddressType}
        onConfirm={labPageData.onConfirmDeadRecipientSend}
        isPending={labPageData.sending}
      />

      <DustChangeChoiceModal
        open={labPageData.dustCase2ModalOpen}
        onOpenChange={(open) => {
          if (!open) labPageData.onCloseDustCase2Modal()
        }}
        exactAmountSats={labPageData.dustCase2ExactAmountSats}
        changeFreeMaxSats={labPageData.dustCase2ChangeFreeMaxSats}
        onKeepExact={labPageData.onDustCase2KeepExact}
        onIncreaseToChangeFree={labPageData.onDustCase2IncreaseToChangeFree}
        isPending={labPageData.sending}
      />

      {section === 'manual' ? (
        <LabManualTransactionCard
          fromAddress={labPageData.fromAddress}
          setFromAddress={labPageData.setFromAddress}
          toAddress={labPageData.toAddress}
          setToAddress={labPageData.setToAddress}
          amountSats={labPageData.amountSats}
          setAmountSats={labPageData.setAmountSats}
          feeRate={labPageData.feeRate}
          setFeeRate={labPageData.setFeeRate}
          onSend={labPageData.onSend}
          sending={labPageData.sending}
          sendDisabledFromDeadEntity={labPageData.sendDisabledFromDeadEntity}
          deadFromEntityDisplayName={labPageData.deadFromEntityDisplayName}
          onClearForm={labPageData.onClearForm}
          hasMinedBlocks={labPageData.blockCount > 0}
        />
      ) : null}

      {section === 'random' ? (
        <LabRandomTransactionCard
          randomTransactionCount={labPageData.randomTransactionCount}
          setRandomTransactionCount={labPageData.setRandomTransactionCount}
          onCreateRandomTransactions={labPageData.onCreateRandomTransactions}
          creatingRandomTransactions={labPageData.creatingRandomTransactions}
          randomBatchProgress={labPageData.randomBatchProgress}
          labEntitiesCount={labPageData.labEntitiesCount}
          hasMinedBlocks={labPageData.blockCount > 0}
        />
      ) : null}

      {section === 'addresses' ? (
        <LabAddressesCard onCopyAddress={labPageData.onCopyAddress} wallets={labPageData.wallets} />
      ) : null}

      {section === 'utxos' ? (
        <LabUtxosCard onCopyAddress={labPageData.onCopyAddress} wallets={labPageData.wallets} />
      ) : null}
    </>
  )
}
