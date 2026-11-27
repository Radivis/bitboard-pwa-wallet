import { Link } from '@tanstack/react-router'
import {
  ArrowLeftRight,
  Bitcoin,
  Blocks,
  CakeSlice,
  Calendar,
  Clock,
  FlaskConical,
  Pickaxe,
  Wallet,
} from 'lucide-react'
import type { LabOwner } from '@/lib/lab/lab-owner'
import { formatAmountInBitcoinDisplayUnit, getAccessibleBitcoinDisplayUnitLabel } from '@/lib/wallet/bitcoin-display-unit'
import { BitcoinAmountDisplay } from '@/components/BitcoinAmountDisplay'
import { designTypeClassName } from '@/components/design/design-type'
import {
  LAB_CARD_BLOCK_FEE_AMOUNT_TEXT_CLASS,
  LAB_CARD_BLOCK_NET_MOVED_AMOUNT_TEXT_CLASS,
} from '@/components/lab/lab-card-amount-text'
import { getOwnerDisplayName, getOwnerIcon } from '@/lib/lab/lab-utils'
import type { WalletSummary } from '@/lib/wallet/wallet-domain-types'
import { cn } from '@/lib/shared/utils'
import { DesignCardDescription } from '@/components/design/DesignCard'

type EntityForOwnerName = {
  labEntityId: number
  entityName: string | null
}

export type LabBlockSquareProps = {
  height: number
  txCount: number
  totalFeesSats: number
  /** Block net moved: sum of non-change outputs per non-coinbase tx (coinbase excluded). */
  netMovedSats: number
  minedOnUnix: number
  minedBy: LabOwner | null
  blockWeightLimitWu: number | null
  nonCoinbaseWeightUsedWu: number | null
  wallets: WalletSummary[]
  entities: readonly EntityForOwnerName[]
  className?: string
}

function weightFillFraction(
  used: number | null | undefined,
  limit: number | null | undefined,
): number | null {
  if (used == null || limit == null || !Number.isFinite(used) || !Number.isFinite(limit)) {
    return null
  }
  if (limit <= 0) return null
  return Math.min(1, Math.max(0, used / limit))
}

export function LabBlockSquare({
  height,
  txCount,
  totalFeesSats,
  netMovedSats,
  minedOnUnix,
  minedBy,
  blockWeightLimitWu,
  nonCoinbaseWeightUsedWu,
  wallets,
  entities,
  className,
}: LabBlockSquareProps) {
  const fillFraction = weightFillFraction(nonCoinbaseWeightUsedWu, blockWeightLimitWu)

  const fillHeightPercent =
    fillFraction != null ? Math.round(fillFraction * 10_000) / 100 : null

  const minedDate = new Date(minedOnUnix * 1000)
  const dateLabel = Number.isFinite(minedOnUnix) && minedOnUnix > 0 ? minedDate.toLocaleDateString() : '—'
  const timeLabel = Number.isFinite(minedOnUnix) && minedOnUnix > 0 ? minedDate.toLocaleTimeString() : '—'
  const netMovedAria = `${formatAmountInBitcoinDisplayUnit(netMovedSats, 'BTC')} ${getAccessibleBitcoinDisplayUnitLabel('BTC', 'lab')}`
  const feesAria = `${formatAmountInBitcoinDisplayUnit(totalFeesSats, 'BTC')} ${getAccessibleBitcoinDisplayUnitLabel('BTC', 'lab')}`
  const minedByDisplayName =
    minedBy != null ? getOwnerDisplayName(minedBy, wallets, entities) : null
  const minerAria = minedByDisplayName ?? 'unknown'
  const fillPercentRounded =
    fillFraction != null ? Math.round(fillFraction * 100) : null
  const ariaWeightHint =
    fillPercentRounded != null
      ? `, non-coinbase weight about ${fillPercentRounded}% of the limit at mining`
      : ''

  const cardAriaLabel = `Block ${height}, ${txCount} transactions, mined by ${minerAria}, total fees ${feesAria}, net moved ${netMovedAria}, mined ${dateLabel} ${timeLabel}${ariaWeightHint}`

  return (
    <div className={cn('group relative block min-w-0', className)}>
      {/* Full-card hit target behind content. Content uses pointer-events-none so clicks reach the link; amount rows opt in with pointer-events-auto (nested <button> inside <a> is invalid HTML and breaks event handling). The group carries hover onto the square. */}
      <Link
        to="/lab/block/$height"
        params={{ height: String(height) }}
        preload={false}
        className="absolute inset-0 z-0 rounded-[20px] outline-none"
        aria-label={cardAriaLabel}
      />
      <div
        data-slot="design-lab-block-square"
        className="pointer-events-none relative z-10 aspect-square min-h-[7.5rem] overflow-hidden rounded-[20px]"
      >
        {fillFraction != null && fillHeightPercent != null ? (
          <div
            data-testid="lab-block-square-fill"
            className="absolute bottom-0 left-0 right-0 z-0 bg-[color-mix(in_srgb,var(--design-lab-block-weight-fill)_15%,transparent)]"
            style={{ height: `${fillHeightPercent}%` }}
          />
        ) : null}

        <div className="design-type-regular relative flex h-full min-h-0 flex-col justify-between gap-1 p-3">
          <div className="grid min-w-0 grid-cols-2 gap-x-1 gap-y-1">
            <span className="flex min-w-0 items-center gap-1 tabular-nums">
              <Blocks
                className="h-4 w-4 shrink-0 text-muted-foreground"
                aria-hidden
              />
              <span className="sr-only">Height</span>
              <span className="design-type-addresses truncate">{height}</span>
            </span>
            <span className="flex min-w-0 items-center justify-end gap-1 tabular-nums">
              <ArrowLeftRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="sr-only">Transactions</span>
              <span>{txCount}</span>
            </span>
          </div>

          <div className="flex min-w-0 items-center gap-1">
            <Pickaxe className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            <span className="sr-only">Mined by</span>
            <span className="flex min-w-0 flex-1 items-center gap-1">
              {minedBy ? (
                <>
                  <span
                    className="design-type-regular min-w-0 flex-1 truncate"
                    title={minedByDisplayName ?? undefined}
                  >
                    {minedByDisplayName}
                  </span>
                  <span
                    className="shrink-0 text-muted-foreground"
                    title={minedBy.kind === 'wallet' ? 'Wallet' : 'Lab entity'}
                  >
                    {getOwnerIcon(minedBy) === 'wallet' ? (
                      <Wallet className="h-4 w-4" aria-hidden />
                    ) : (
                      <FlaskConical className="h-4 w-4" aria-hidden />
                    )}
                    <span className="sr-only">
                      {minedBy.kind === 'wallet' ? 'Wallet' : 'Lab entity'}
                    </span>
                  </span>
                </>
              ) : (
                <DesignCardDescription className="inline">unknown</DesignCardDescription>
              )}
            </span>
          </div>

          <div className="flex min-w-0 items-center gap-1">
            <CakeSlice className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            <span className="sr-only">Total fees</span>
            <span className="ml-auto min-w-0 text-right">
              <BitcoinAmountDisplay
                amountSats={totalFeesSats}
                size="sm"
                className={LAB_CARD_BLOCK_FEE_AMOUNT_TEXT_CLASS}
              />
            </span>
          </div>

          <div className="flex min-w-0 items-center gap-1">
            <Bitcoin className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            <span className="sr-only">Net moved {netMovedAria}</span>
            <span className="ml-auto min-w-0 text-right">
              <BitcoinAmountDisplay
                amountSats={netMovedSats}
                size="sm"
                className={LAB_CARD_BLOCK_NET_MOVED_AMOUNT_TEXT_CLASS}
              />
            </span>
          </div>

          <div
            className={cn(
              designTypeClassName.metadata,
              'flex min-w-0 flex-col gap-0.5 text-[var(--design-text-card-description)]',
            )}
          >
            <span className="flex min-w-0 items-center gap-1">
              <Calendar className="h-4 w-4 shrink-0" aria-hidden />
              <span className="sr-only">Mined on date</span>
              <span className="ml-auto min-w-0 truncate text-right">{dateLabel}</span>
            </span>
            <span className="flex min-w-0 items-center gap-1">
              <Clock className="h-4 w-4 shrink-0" aria-hidden />
              <span className="sr-only">Mined on time</span>
              <span className="ml-auto min-w-0 truncate text-right tabular-nums">{timeLabel}</span>
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}
