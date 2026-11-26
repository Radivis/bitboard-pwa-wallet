import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import {
  DesignCardDescription,
  DesignCardTitle,
} from '@/components/design/DesignCard'
import { InfomodeWrapper } from '@/components/infomode/InfomodeWrapper'
import { CardPagination } from '@/components/CardPagination'
import { DesignLabTransactionCard } from '@/components/design/DesignLabTransactionCard'
import {
  LabTransactionCardGrid,
  labTransactionCardGridCellClassName,
} from '@/components/lab/LabTransactionCardGrid'
import { LAB_CARD_PAGE_SIZE } from '@/lib/lab/lab-paginated-queries'
import { netMovedSatsFromMempoolEntry } from '@/lib/lab/lab-tx-net-moved'
import { truncateAddress } from '@/lib/wallet/bitcoin-utils'
import type { MempoolEntry } from '@/workers/lab-api'
import type { WalletSummary } from '@/lib/wallet/wallet-domain-types'
import { useLabChainStateQuery } from '@/hooks/useLabChainStateQuery'

export function LabMempoolCard({
  mempool,
  wallets,
}: {
  mempool: MempoolEntry[]
  wallets: WalletSummary[]
}) {
  const { data: labState } = useLabChainStateQuery()
  const entities = labState?.entities ?? []
  const [pageIndex, setPageIndex] = useState(0)
  const totalCount = mempool.length
  const maxPage = Math.max(0, Math.ceil(totalCount / LAB_CARD_PAGE_SIZE) - 1)

  useEffect(() => {
    if (pageIndex > maxPage) setPageIndex(maxPage)
  }, [maxPage, pageIndex])

  const pageEntries = mempool.slice(
    pageIndex * LAB_CARD_PAGE_SIZE,
    (pageIndex + 1) * LAB_CARD_PAGE_SIZE,
  )

  return (
    <InfomodeWrapper
      infoId="lab-mempool-card"
      infoTitle="Mempool (lab)"
      infoText="The mempool lists transactions that have been created in the lab but not yet included in a block. Once mined, they leave this list and appear under their block details page."
      className="flex flex-col gap-4"
    >
      <div className="flex flex-col gap-1.5">
        <DesignCardTitle>Mempool</DesignCardTitle>
        <DesignCardDescription>Unconfirmed transactions waiting for mining</DesignCardDescription>
      </div>
      {totalCount === 0 ? (
        <p className="design-type-regular text-muted-foreground py-2">
          Mempool is empty. Create a transaction to see it here.
        </p>
      ) : (
        <CardPagination
          pageSize={LAB_CARD_PAGE_SIZE}
          totalCount={totalCount}
          pageIndex={pageIndex}
          onPageChange={setPageIndex}
          ariaLabel="Mempool page"
          controlsPlacement="top"
        >
          <LabTransactionCardGrid surface="page">
            {pageEntries.map((tx) => {
              const amountSats = netMovedSatsFromMempoolEntry(tx)
              return (
                <Link
                  key={tx.txid}
                  to="/lab/tx/$txid"
                  params={{ txid: tx.txid }}
                  className={labTransactionCardGridCellClassName}
                  aria-label={`Open transaction ${truncateAddress(tx.txid)}`}
                >
                  <DesignLabTransactionCard
                    sender={tx.sender}
                    receiver={tx.receiver}
                    amountSats={amountSats}
                    feeSats={tx.feeSats}
                    wallets={wallets}
                    entities={entities}
                    variant="transfer"
                    className="h-full w-full"
                  />
                </Link>
              )
            })}
          </LabTransactionCardGrid>
        </CardPagination>
      )}
    </InfomodeWrapper>
  )
}
