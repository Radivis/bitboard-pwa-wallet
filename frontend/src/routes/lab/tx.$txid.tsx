import { useState, useEffect, useCallback } from 'react'
import { createFileRoute, Link, useSearch } from '@tanstack/react-router'
import { DesignButton } from '@/components/design/DesignButton'
import { sectionGapClassName } from '@/components/design/section-gap'
import {
  DesignCard,
  DesignCardContent,
  DesignCardDescription,
  DesignCardHeader,
  DesignCardTitle,
} from '@/components/design/DesignCard'
import { PageHeader } from '@/components/PageHeader'
import { InfomodeWrapper } from '@/components/infomode/InfomodeWrapper'
import { DesignBadge } from '@/components/design/DesignBadge'
import { getLabWorker, initLabWorkerWithState } from '@/workers/lab-factory'
import { runLabOp } from '@/lib/lab/lab-coordinator'
import { truncateAddress } from '@/lib/wallet/bitcoin-utils'
import { BitcoinAmountDisplay } from '@/components/BitcoinAmountDisplay'
import type { LabTxDetails } from '@/workers/lab-api'
import { Copy, ArrowLeft, Wallet, FlaskConical } from 'lucide-react'
import { toast } from 'sonner'
import { isCoinbase } from '@/lib/lab/lab-operations'
import { getOwnerIcon } from '@/lib/lab/lab-utils'
import { LabOwnerDisplayWithAddressType } from '@/components/lab/LabOwnerDisplayWithAddressType'
import { useWallets } from '@/db/hooks'
import { useLabChainStateQuery } from '@/hooks/useLabChainStateQuery'
import { cn } from '@/lib/shared/utils'

export const Route = createFileRoute('/lab/tx/$txid')({
  validateSearch: (
    search: Record<string, unknown>,
  ): { highlightVout?: number } => {
    const highlightVoutFromSearch = search.highlightVout
    if (
      highlightVoutFromSearch === undefined ||
      highlightVoutFromSearch === null ||
      highlightVoutFromSearch === ''
    ) {
      return {}
    }
    const highlightVoutIndex =
      typeof highlightVoutFromSearch === 'number'
        ? highlightVoutFromSearch
        : Number.parseInt(String(highlightVoutFromSearch), 10)
    if (!Number.isFinite(highlightVoutIndex) || highlightVoutIndex < 0) return {}
    return { highlightVout: Math.floor(highlightVoutIndex) }
  },
  component: LabTxViewerPage,
})

function LabTxViewerPage() {
  const { txid } = Route.useParams()
  const { highlightVout } = useSearch({ from: '/lab/tx/$txid' })
  const [tx, setTx] = useState<LabTxDetails | null | undefined>(undefined)
  const { data: wallets = [] } = useWallets()
  const { data: labState } = useLabChainStateQuery()
  const entities = labState?.entities ?? []

  const loadTx = useCallback(async () => {
    try {
      const details = await runLabOp(async () => {
        await initLabWorkerWithState()
        return getLabWorker().getTransaction(txid)
      })
      setTx(details ?? null)
    } catch {
      setTx(null)
    }
  }, [txid])

  useEffect(() => {
    loadTx()
  }, [loadTx])

  useEffect(() => {
    if (highlightVout === undefined || tx == null) return
    const id = `lab-tx-vout-${highlightVout}`
    const voutElement = document.getElementById(id)
    voutElement?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [highlightVout, txid, tx])

  const handleCopyTxid = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(txid)
      toast.success('Transaction id copied to clipboard')
    } catch {
      toast.error('Failed to copy transaction id')
    }
  }, [txid])

  if (tx === undefined) {
    return (
      <div className="space-y-6">
        <DesignCardDescription>Loading transaction...</DesignCardDescription>
      </div>
    )
  }

  if (tx === null) {
    return (
      <div className="space-y-6">
        <DesignCardDescription>Transaction not found.</DesignCardDescription>
        <Link to="/lab/blocks" preload={false}>
          <DesignButton appearance="secondary" icon={<ArrowLeft aria-hidden />}>
            Back to lab
          </DesignButton>
        </Link>
      </div>
    )
  }

  const totalInputs = tx.inputs.reduce((sum, input) => sum + input.amountSats, 0)
  const totalOutputs = tx.outputs.reduce((sum, output) => sum + output.amountSats, 0)
  const feeSats = isCoinbase(tx) ? 0 : totalInputs - totalOutputs
  const timestamp =
    tx.blockTime > 0 ? new Date(tx.blockTime * 1000).toLocaleString() : null
  const confirmationsText =
    tx.confirmations === 0
      ? 'Unconfirmed (0 confirmations)'
      : `${tx.confirmations} confirmations`

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2">
        <Link to="/lab/blocks" preload={false}>
          <DesignButton appearance="tertiary" className="h-12 w-12 px-0" aria-label="Back to lab" icon={<ArrowLeft aria-hidden />} />
        </Link>
        <div className="flex items-center gap-2">
          <PageHeader title="Transaction" icon={FlaskConical} />
          {isCoinbase(tx) ? (
            <DesignBadge>Coinbase</DesignBadge>
          ) : null}
        </div>
      </div>

      <InfomodeWrapper
        infoId="lab-tx-detail-summary-card"
        infoTitle="Transaction summary"
        infoText="The transaction id is the fingerprint of this payment on the lab chain—share it to refer to exactly this transfer. Confirmations count blocks mined on top: zero means it is still waiting in the mempool like a real network. “Total out” adds up every output amount; the fee is what is left from inputs minus outputs—the incentive that would go to a miner on mainnet (here it helps you read economic cost in the simulator)."
        className="rounded-xl"
      >
        <DesignCard>
          <DesignCardHeader>
            <div className="flex items-center justify-between gap-2">
              <DesignCardTitle className="break-all">
                <span className="design-type-addresses">{txid}</span>
              </DesignCardTitle>
              <DesignButton appearance="tertiary" className="h-12 w-12 shrink-0 px-0" onClick={handleCopyTxid} aria-label="Copy transaction id" icon={<Copy aria-hidden />} />
            </div>
            <DesignCardDescription>
              {timestamp ? `${timestamp} · ` : ''}
              {confirmationsText}
              {' · '}
              <span className="inline-flex flex-wrap items-center gap-x-1 gap-y-1">
                <BitcoinAmountDisplay amountSats={totalOutputs} size="sm" />
                <span>total out ·</span>
                <BitcoinAmountDisplay amountSats={feeSats} size="sm" />
                <span>fee</span>
              </span>
            </DesignCardDescription>
          </DesignCardHeader>
        </DesignCard>
      </InfomodeWrapper>

      <InfomodeWrapper
        infoId="lab-tx-detail-inputs-card"
        infoTitle="Inputs"
        infoText="Each input spends a specific previous output from an earlier transaction. Follow the link to open that funding transaction and highlight which output is being spent. The address line shows where the coins came from; the owner badge shows whether that coin belonged to a named lab participant or your loaded wallet. Block-reward coinbase transactions use a synthetic reference (all-zero transaction id and maximum output index) instead of spending a prior coin."
        className="rounded-xl"
      >
        <DesignCard>
          <DesignCardHeader>
            <DesignCardTitle>Inputs</DesignCardTitle>
            <DesignCardDescription>Inputs to this transaction</DesignCardDescription>
          </DesignCardHeader>
          <DesignCardContent>
            {isCoinbase(tx) ? (
              <div className="design-type-regular space-y-2">
                <DesignCardDescription>
                  One coinbase input (no previous output spent).
                </DesignCardDescription>
                {tx.inputs.map((input, index) => (
                  <DesignCard
                    key={`coinbase-${index}`}
                    elevation={2}
                    cornerSize="small"
                    className="design-type-addresses gap-1 p-3"
                  >
                    <div>
                      <DesignCardDescription className="inline">Previous transaction:</DesignCardDescription>{' '}
                      <span className="break-all">{input.prevTxid ?? '(null)'}</span>
                    </div>
                    <div>
                      <DesignCardDescription className="inline">Output index:</DesignCardDescription>{' '}
                      {input.prevVout != null ? `0x${input.prevVout.toString(16)}` : '—'}
                    </div>
                    <div>
                      <DesignCardDescription className="inline">sequence:</DesignCardDescription>{' '}
                      {input.sequence != null ? `0x${input.sequence.toString(16)}` : '—'}
                    </div>
                  </DesignCard>
                ))}
              </div>
            ) : tx.inputs.length === 0 ? (
              <DesignCardDescription>No inputs</DesignCardDescription>
            ) : (
              <div className={cn('flex flex-col', sectionGapClassName)}>
                {tx.inputs.map((input, inputIndex) => {
                  const hasPrevout =
                    input.prevTxid != null &&
                    input.prevTxid !== '' &&
                    input.prevVout != null &&
                    input.prevVout !== undefined
                  return (
                    <div
                      key={`${input.address}-${inputIndex}`}
                      className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-4"
                    >
                      <div className="flex flex-1 flex-col gap-0.5 min-w-0">
                        {hasPrevout ? (
                          <Link
                            to="/lab/tx/$txid"
                            params={{ txid: input.prevTxid! }}
                            search={{ highlightVout: input.prevVout! }}
                            className="design-type-addresses text-link hover:underline break-all"
                            preload={false}
                          >
                            {truncateAddress(input.prevTxid!, 10, 10)} : {input.prevVout}
                          </Link>
                        ) : null}
                        <span className="design-type-addresses break-all text-muted-foreground">
                          {truncateAddress(input.address)}
                        </span>
                      </div>
                      <span className="flex items-center gap-1 shrink-0">
                        {input.owner ? (
                          getOwnerIcon(input.owner) === 'wallet' ? (
                            <Wallet className="h-4 w-4" />
                          ) : (
                            <FlaskConical className="h-4 w-4" />
                          )
                        ) : null}
                        {input.owner ? (
                          <LabOwnerDisplayWithAddressType
                            owner={input.owner}
                            wallets={wallets}
                            entities={entities}
                          />
                        ) : (
                          <DesignBadge>unknown</DesignBadge>
                        )}
                      </span>
                      <span className="text-right sm:shrink-0">
                        <BitcoinAmountDisplay amountSats={input.amountSats} size="sm" />
                      </span>
                    </div>
                  )
                })}
              </div>
            )}
          </DesignCardContent>
        </DesignCard>
      </InfomodeWrapper>

      <InfomodeWrapper
        infoId="lab-tx-detail-outputs-card"
        infoTitle="Outputs"
        infoText="Outputs are the destinations of the payment: amounts locked to specific addresses. A row marked “Change” is not a second recipient—it is your wallet sending leftover value back to yourself after spending a larger coin than the payment amount, exactly like real Bitcoin wallets do to avoid losing the remainder."
        className="rounded-xl"
      >
        <DesignCard>
          <DesignCardHeader>
            <DesignCardTitle>Outputs</DesignCardTitle>
            <DesignCardDescription>Outputs from this transaction</DesignCardDescription>
          </DesignCardHeader>
          <DesignCardContent>
            {tx.outputs.length === 0 ? (
              <DesignCardDescription>No outputs</DesignCardDescription>
            ) : (
              <div className={cn('flex flex-col', sectionGapClassName)}>
                {tx.outputs.map((output, index) => {
                  const highlighted = highlightVout === index
                  const rowClassName = cn(
                    'gap-1 sm:flex-row sm:items-center sm:gap-4',
                    highlighted ? 'p-3' : 'flex flex-col rounded-md -mx-1 px-1',
                  )
                  const rowBody = (
                    <>
                      <span className="design-type-addresses break-all min-w-0 sm:flex-1">
                        {truncateAddress(output.address)}
                      </span>
                      <div className="flex min-w-0 flex-nowrap items-center gap-2 overflow-x-auto sm:shrink-0 sm:gap-4 sm:overflow-visible">
                        <span className="flex min-w-0 items-center gap-1">
                          {output.owner ? (
                            getOwnerIcon(output.owner) === 'wallet' ? (
                              <Wallet className="h-4 w-4 shrink-0" />
                            ) : (
                              <FlaskConical className="h-4 w-4 shrink-0" />
                            )
                          ) : null}
                          {output.owner ? (
                            <LabOwnerDisplayWithAddressType
                              owner={output.owner}
                              wallets={wallets}
                              entities={entities}
                            />
                          ) : (
                            <DesignBadge>unknown</DesignBadge>
                          )}
                        </span>
                        <span className="shrink-0 text-right">
                          <BitcoinAmountDisplay amountSats={output.amountSats} size="sm" />
                        </span>
                        {output.isChange && (
                          <DesignBadge>Change</DesignBadge>
                        )}
                      </div>
                    </>
                  )
                  if (highlighted) {
                    return (
                      <DesignCard
                        id={`lab-tx-vout-${index}`}
                        data-testid={`lab-tx-vout-${index}`}
                        key={`${output.address}-${index}`}
                        elevation={2}
                        cornerSize="small"
                        className={rowClassName}
                      >
                        {rowBody}
                      </DesignCard>
                    )
                  }
                  return (
                    <div
                      id={`lab-tx-vout-${index}`}
                      data-testid={`lab-tx-vout-${index}`}
                      key={`${output.address}-${index}`}
                      className={rowClassName}
                    >
                      {rowBody}
                    </div>
                  )
                })}
              </div>
            )}
          </DesignCardContent>
        </DesignCard>
      </InfomodeWrapper>
    </div>
  )
}
