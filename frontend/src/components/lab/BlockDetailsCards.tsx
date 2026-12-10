import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import {
  DesignCard,
  DesignCardContent,
  DesignCardDescription,
  DesignCardHeader,
  DesignCardTitle,
} from '@/components/design/DesignCard'
import { InfomodeWrapper } from '@/components/infomode/InfomodeWrapper'
import { truncateAddress } from '@/lib/wallet/bitcoin-utils'
import { BitcoinAmountDisplay } from '@/components/BitcoinAmountDisplay'
import { LabOwnerDisplayWithAddressType } from '@/components/lab/LabOwnerDisplayWithAddressType'
import { DesignLabTransactionCard } from '@/components/design/DesignLabTransactionCard'
import { CardGrid, cardGridCellClassName } from '@/components/lab/CardGrid'
import { useLabChainStateQuery } from '@/hooks/useLabChainStateQuery'
import type { LabBlockDetails } from '@/workers/lab-api'
import {
  LabBlockHeaderInfomodeContent,
  LabBlockMerkleRootInfomodeContent,
} from '@/components/lab/LabBlockHeaderInfomodeContent'
import { CardPagination } from '@/components/CardPagination'
import { isCoinbase } from '@/lib/lab/lab-operations'
import { netMovedSatsForBlock } from '@/lib/lab/lab-tx-net-moved'
import { useLabBlockTransactionsPage } from '@/hooks/useLabPaginatedQueries'
import { LAB_CARD_PAGE_SIZE } from '@/lib/lab/lab-paginated-queries'
import type { AddressType, WalletSummary } from '@/lib/wallet/wallet-domain-types'
import { useWalletStore } from '@/stores/walletStore'

function HeaderField({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-1">
      <p className="design-type-metadata uppercase text-muted-foreground">{label}</p>
      <p className="design-type-addresses break-all">{value}</p>
    </div>
  )
}

export function LabBlockHeaderCard({ block }: { block: LabBlockDetails }) {
  return (
    <InfomodeWrapper
      infoId="lab-block-detail-header-card"
      infoComponent={LabBlockHeaderInfomodeContent}
      className="rounded-xl"
    >
      <DesignCard>
        <DesignCardHeader>
          <DesignCardTitle>Block Header</DesignCardTitle>
          <DesignCardDescription>Core header fields for this block</DesignCardDescription>
        </DesignCardHeader>
        <DesignCardContent className="grid gap-4">
          <InfomodeWrapper
            infoId="lab-block-field-version"
            infoTitle="Version"
            infoText="Block version number. Consensus upgrades sometimes coordinate using version bits; nodes interpret known versions under the current rules."
          >
            <HeaderField label="Version" value={String(block.header.version)} />
          </InfomodeWrapper>
          <InfomodeWrapper
            infoId="lab-block-field-prev-hash"
            infoTitle="Previous block hash"
            infoText="Hash of the previous block’s header. This links the block into the chain so every block confirms all history before it."
          >
            <HeaderField label="Previous block hash" value={block.header.previousBlockHash} />
          </InfomodeWrapper>
          <InfomodeWrapper
            infoId="lab-block-field-merkle-root"
            infoComponent={LabBlockMerkleRootInfomodeContent}
          >
            <HeaderField label="Merkle root" value={block.header.merkleRoot} />
          </InfomodeWrapper>
          <InfomodeWrapper
            infoId="lab-block-field-timestamp"
            infoTitle="Timestamp"
            infoText="Unix time (seconds) in the header. The network uses it for difficulty adjustment and as a loose ordering hint; it is not a perfect clock."
          >
            <HeaderField
              label="Timestamp"
              value={`${block.header.timestamp} (${new Date(block.header.timestamp * 1000).toLocaleString()})`}
            />
          </InfomodeWrapper>
          <InfomodeWrapper
            infoId="lab-block-field-target"
            infoTitle="Target"
            infoText="Mining difficulty: compact nBits and the expanded 256-bit target. A valid block hash must be numerically below this target (proof-of-work)."
          >
            <HeaderField
              label="Target"
              value={`bits=${block.header.targetBits} expanded=${block.header.targetExpanded}`}
            />
          </InfomodeWrapper>
          <InfomodeWrapper
            infoId="lab-block-field-nonce"
            infoTitle="Nonce"
            infoText="A 32-bit field miners change (along with extra nonce space in coinbase when needed) to search for a header hash below the target."
          >
            <HeaderField label="Nonce" value={String(block.header.nonce)} />
          </InfomodeWrapper>
          <InfomodeWrapper
            infoId="lab-block-field-header-hash"
            infoTitle="Block header hash"
            infoText="Double SHA-256 of the 80-byte header, usually shown reversed for display. This is the block identifier peers gossip and explorers show."
          >
            <HeaderField label="Block header hash" value={block.header.blockHeaderHash} />
          </InfomodeWrapper>
        </DesignCardContent>
      </DesignCard>
    </InfomodeWrapper>
  )
}

export function LabBlockMetadataCard({
  block,
  wallets,
}: {
  block: LabBlockDetails
  wallets: WalletSummary[]
}) {
  const { data: labState } = useLabChainStateQuery()
  const entities = labState?.entities ?? []
  const txDetails = labState?.txDetails ?? []
  const netMovedSats = netMovedSatsForBlock(txDetails, block.metadata.height)
  const mineOperation = labState?.mineOperations?.find(
    (mineOperationRecord) => mineOperationRecord.height === block.metadata.height,
  )
  const weightAtMiningRecorded =
    mineOperation?.blockWeightLimitWu != null &&
    mineOperation?.nonCoinbaseWeightUsedWu != null &&
    Number.isFinite(mineOperation.blockWeightLimitWu) &&
    Number.isFinite(mineOperation.nonCoinbaseWeightUsedWu)

  return (
    <InfomodeWrapper
      infoId="lab-block-detail-contextual-data-card"
      infoTitle="Contextual data"
      infoText="Where this block sits in the chain, when it was mined, who received the subsidy, how many transactions it contains, the fees from non-coinbase transactions, net moved BTC (sum of non-change outputs from non-coinbase transactions only; coinbase excluded), and (when recorded) the non-coinbase weight used versus the lab limit at mining time."
      className="rounded-xl"
    >
      <DesignCard>
        <DesignCardHeader>
          <DesignCardTitle>Contextual data</DesignCardTitle>
          <DesignCardDescription>Block summary and mining context</DesignCardDescription>
        </DesignCardHeader>
        <DesignCardContent className="design-type-regular grid gap-3">
          <div><DesignCardDescription className="inline">Height:</DesignCardDescription> {block.metadata.height}</div>
          <div>
            <DesignCardDescription className="inline">Mined on:</DesignCardDescription>{' '}
            {new Date(block.metadata.minedOn * 1000).toLocaleString()}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <DesignCardDescription className="inline">Mined by:</DesignCardDescription>
            {block.metadata.minedBy ? (
              <LabOwnerDisplayWithAddressType
                owner={block.metadata.minedBy}
                wallets={wallets}
                entities={entities}
              />
            ) : (
              'unknown'
            )}
          </div>
          <div>
            <DesignCardDescription className="inline">Number of transactions:</DesignCardDescription>{' '}
            {block.metadata.numberOfTransactions}
          </div>
          <div>
            <DesignCardDescription className="inline">Total fees:</DesignCardDescription>{' '}
            <BitcoinAmountDisplay amountSats={block.metadata.totalFeesSats} size="sm" />
          </div>
          <div>
            <DesignCardDescription className="inline">Net moved:</DesignCardDescription>{' '}
            <BitcoinAmountDisplay amountSats={netMovedSats} size="sm" />
          </div>
          {weightAtMiningRecorded && mineOperation != null ? (
            <div>
              <DesignCardDescription className="inline">Non-coinbase weight (at mining):</DesignCardDescription>{' '}
              <span className="design-type-addresses tabular-nums">
                {mineOperation.nonCoinbaseWeightUsedWu} / {mineOperation.blockWeightLimitWu} WU
              </span>
            </div>
          ) : null}
        </DesignCardContent>
      </DesignCard>
    </InfomodeWrapper>
  )
}

function labBlockTxList(
  txs: LabBlockDetails['transactions'],
  wallets: WalletSummary[],
  entities: readonly {
    labEntityId: number
    entityName: string | null
    addressType: AddressType
  }[],
  isTemplate: boolean,
) {
  return (
    <CardGrid>
      {txs.map((tx) => {
        const coinbaseNoTxPageYet = isTemplate && isCoinbase(tx)
        const isCoinbaseTx = isCoinbase(tx)
        const transactionCard = (
          <DesignLabTransactionCard
            sender={tx.sender}
            receiver={tx.receiver}
            amountSats={tx.amountSats}
            feeSats={tx.feeSats}
            wallets={wallets}
            entities={entities}
            variant={isCoinbaseTx ? 'coinbase' : 'transfer'}
            className="h-full w-full"
          />
        )
        return coinbaseNoTxPageYet ? (
          <div key={tx.txid} className={cardGridCellClassName}>
            {transactionCard}
          </div>
        ) : (
          <Link
            key={tx.txid}
            to="/lab/tx/$txid"
            params={{ txid: tx.txid }}
            className={cardGridCellClassName}
            aria-label={`Open transaction ${truncateAddress(tx.txid)}`}
          >
            {transactionCard}
          </Link>
        )
      })}
    </CardGrid>
  )
}

export function LabBlockTransactionsCard({
  block,
  wallets,
}: {
  block: LabBlockDetails
  wallets: WalletSummary[]
}) {
  const [pageIndex, setPageIndex] = useState(0)
  const isTemplate = block.isTemplate
  const blockHeight = block.metadata.height
  const labNetworkEnabled = useWalletStore((walletState) => walletState.networkMode === 'lab')
  const { data: labState } = useLabChainStateQuery()
  const entities = labState?.entities ?? []

  const minedQuery = useLabBlockTransactionsPage(blockHeight, pageIndex, {
    enabled: !isTemplate && labNetworkEnabled,
  })

  useEffect(() => {
    setPageIndex(0)
  }, [isTemplate, blockHeight])

  const totalCount = isTemplate
    ? block.transactions.length
    : minedQuery.data?.totalCount ?? block.metadata.numberOfTransactions

  const txsForPage = isTemplate
    ? block.transactions.slice(
        pageIndex * LAB_CARD_PAGE_SIZE,
        (pageIndex + 1) * LAB_CARD_PAGE_SIZE,
      )
    : (minedQuery.data?.transactions ?? [])

  const showLoading = !isTemplate && minedQuery.isLoading && txsForPage.length === 0

  return (
    <InfomodeWrapper
      infoId="lab-block-detail-transactions-card"
      infoTitle="Transactions"
      infoText="All transactions included in this block. Open a transaction to inspect inputs and outputs in detail."
      className="rounded-xl"
    >
      <DesignCard>
        <DesignCardHeader>
          <DesignCardTitle>Transactions</DesignCardTitle>
          <DesignCardDescription>Transactions included in this block</DesignCardDescription>
        </DesignCardHeader>
        <DesignCardContent>
          {totalCount === 0 ? (
            <DesignCardDescription>No transactions in this block.</DesignCardDescription>
          ) : showLoading ? (
            <DesignCardDescription>Loading transactions…</DesignCardDescription>
          ) : minedQuery.isError && !isTemplate ? (
            <p className="design-type-regular text-[var(--design-status-error-foreground)]">Could not load transactions.</p>
          ) : (
            <CardPagination
              pageSize={LAB_CARD_PAGE_SIZE}
              totalCount={totalCount}
              pageIndex={pageIndex}
              onPageChange={setPageIndex}
              ariaLabel="Transactions page"
            >
              {labBlockTxList(txsForPage, wallets, entities, isTemplate)}
            </CardPagination>
          )}
        </DesignCardContent>
      </DesignCard>
    </InfomodeWrapper>
  )
}
