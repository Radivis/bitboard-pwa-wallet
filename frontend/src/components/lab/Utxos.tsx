import { useEffect, useState } from 'react'
import { DesignButton } from '@/components/design/DesignButton'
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
import {
  getOwnerDisplayNameWithAddressTypeAria,
  getOwnerIcon,
} from '@/lib/lab/lab-utils'
import { LabOwnerDisplayWithAddressType } from '@/components/lab/LabOwnerDisplayWithAddressType'
import { isLabEntityOwnerGroupDead } from '@/lib/lab/lab-owner'
import { useLabChainStateQuery } from '@/hooks/useLabChainStateQuery'
import { CardPagination } from '@/components/CardPagination'
import { useLabOwnerKeysPage, useLabUtxosForOwnerPage } from '@/hooks/useLabPaginatedQueries'
import {
  LAB_ADDRESS_UTXO_OWNER_PAGE_SIZE,
  LAB_ENTITY_INNER_PAGE_SIZE,
} from '@/lib/lab/lab-paginated-queries'
import type { AddressType, WalletSummary } from '@/lib/wallet/wallet-domain-types'
import { useWalletStore } from '@/stores/walletStore'
import { Badge } from '@/components/ui/badge'
import { Wallet, FlaskConical, Copy, Skull } from 'lucide-react'

function LabOwnerUtxosInner({
  ownerKey,
  wallets,
  entities,
  onCopyAddress,
  utxoPageIndex,
  onUtxoPageChange,
}: {
  ownerKey: string
  wallets: WalletSummary[]
  entities: readonly {
    labEntityId: number
    entityName: string | null
    isDead: boolean
    addressType: AddressType
  }[]
  onCopyAddress: (address: string) => void
  utxoPageIndex: number
  onUtxoPageChange: (pageIndex: number) => void
}) {
  const labNetworkEnabled = useWalletStore((walletState) => walletState.networkMode === 'lab')
  const { data: utxosPage } = useLabUtxosForOwnerPage(ownerKey, utxoPageIndex, {
    enabled: labNetworkEnabled,
  })
  const utxos = utxosPage?.utxos ?? []
  const totalCount = utxosPage?.totalCount ?? 0

  return (
    <CardPagination
      pageSize={LAB_ENTITY_INNER_PAGE_SIZE}
      totalCount={totalCount}
      pageIndex={utxoPageIndex}
      onPageChange={onUtxoPageChange}
      ariaLabel={`UTXOs page for ${getOwnerDisplayNameWithAddressTypeAria(ownerKey, wallets, entities)}`}
      controlsPlacement="top"
    >
      <div className="space-y-2">
        <div className="design-type-emphasis flex gap-4 text-muted-foreground">
          <span className="min-w-0 flex-1">Address</span>
          <span className="w-28 shrink-0 text-right">Amount</span>
        </div>
        {utxos.map((utxo) => (
          <div key={`${utxo.txid}:${utxo.vout}`} className="flex items-center gap-4 py-2">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <span className="design-type-addresses min-w-0 break-all">
                {truncateAddress(utxo.address)}
              </span>
              <DesignButton
                appearance="tertiary"
                className="h-12 w-12 shrink-0 px-0"
                onClick={() => onCopyAddress(utxo.address)}
                aria-label={`Copy ${truncateAddress(utxo.address)}`}
                icon={<Copy aria-hidden />}
              />
            </div>
            <span className="w-28 shrink-0 text-right">
              <BitcoinAmountDisplay amountSats={utxo.amountSats} size="sm" />
            </span>
          </div>
        ))}
      </div>
    </CardPagination>
  )
}

export function LabUtxosCard({
  onCopyAddress,
  wallets,
}: {
  onCopyAddress: (address: string) => void
  wallets: WalletSummary[]
}) {
  const [ownerPageIndex, setOwnerPageIndex] = useState(0)
  const [innerUtxoPageByOwner, setInnerUtxoPageByOwner] = useState<Record<string, number>>({})

  const labNetworkEnabled = useWalletStore((walletState) => walletState.networkMode === 'lab')
  const { data: labState } = useLabChainStateQuery()
  const entities = labState?.entities ?? []
  const { data: ownerPage, isLoading, isError } = useLabOwnerKeysPage(ownerPageIndex, {
    enabled: labNetworkEnabled,
  })

  useEffect(() => {
    setInnerUtxoPageByOwner({})
  }, [ownerPageIndex])

  const ownerKeys = ownerPage?.ownerKeys ?? []
  const totalOwnerCount = ownerPage?.totalCount ?? 0

  return (
    <InfomodeWrapper
      infoId="lab-utxos-card"
      infoTitle="UTXOs (lab)"
      infoText="UTXO stands for unspent transaction output—each row is a discrete chunk of coins sitting on an address until you spend it. Bitcoin wallets track these pieces rather than a single “account balance.” Here they are grouped by owner so you can see which lab identity or wallet holds spendable outputs before you build a transaction.

This is not the same as the Addresses section: Addresses shows one combined balance per address. This list shows each unspent output on its own row, so one address can appear multiple times if several separate coins still sit there."
      className="flex flex-col gap-4"
    >
      <div className="flex flex-col gap-1.5">
        <DesignCardTitle>UTXOs</DesignCardTitle>
        <DesignCardDescription>
          Each unspent coin (output) as its own row—not merged per address like the Addresses section.
        </DesignCardDescription>
      </div>
      {isLoading && totalOwnerCount === 0 ? (
        <p className="design-type-regular text-muted-foreground py-4">Loading UTXOs…</p>
      ) : isError ? (
        <p className="design-type-regular text-destructive py-4">Could not load UTXOs.</p>
      ) : totalOwnerCount === 0 ? (
        <p className="design-type-regular text-muted-foreground py-4">
          No UTXOs yet. Mine blocks to create coinbase outputs.
        </p>
      ) : (
        <CardPagination
          pageSize={LAB_ADDRESS_UTXO_OWNER_PAGE_SIZE}
          totalCount={totalOwnerCount}
          pageIndex={ownerPageIndex}
          onPageChange={setOwnerPageIndex}
          ariaLabel="UTXO owner groups page"
          controlsPlacement="top"
        >
          <div className="space-y-5">
            {ownerKeys.map((owner) => (
              <DesignCard
                key={owner}
                elevation={1}
                role="group"
                aria-label={`${getOwnerDisplayNameWithAddressTypeAria(owner, wallets, entities)} — UTXOs in this group`}
              >
                <DesignCardHeader>
                  <DesignCardTitle className="flex-wrap">
                    {getOwnerIcon(owner) === 'wallet' ? (
                      <Wallet className="h-4 w-4" />
                    ) : (
                      <FlaskConical className="h-4 w-4" />
                    )}
                    <LabOwnerDisplayWithAddressType
                      owner={owner}
                      wallets={wallets}
                      entities={entities}
                    />
                    {isLabEntityOwnerGroupDead(owner, entities) ? (
                      <Badge variant="secondary" className="gap-1">
                        <Skull className="h-3 w-3" />
                        Dead
                      </Badge>
                    ) : null}
                  </DesignCardTitle>
                </DesignCardHeader>
                <DesignCardContent>
                  <LabOwnerUtxosInner
                    ownerKey={owner}
                    wallets={wallets}
                    entities={entities}
                    onCopyAddress={onCopyAddress}
                    utxoPageIndex={innerUtxoPageByOwner[owner] ?? 0}
                    onUtxoPageChange={(page) =>
                      setInnerUtxoPageByOwner((prev) => ({ ...prev, [owner]: page }))
                    }
                  />
                </DesignCardContent>
              </DesignCard>
            ))}
          </div>
        </CardPagination>
      )}
    </InfomodeWrapper>
  )
}
