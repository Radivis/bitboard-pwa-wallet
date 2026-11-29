import { DesignVtxoCard } from '@/components/design/DesignVtxoCard'
import { DesignTag } from '@/components/design/DesignTag'
import { BarkVtxoStateIcon } from '@/components/bark/BarkVtxoStateIcon'
import { formatBarkVtxoExpiry, type BarkBitcoinNetwork } from '@/lib/bark/bark-vtxo-expiry'
import {
  formatBarkVtxoCreatedAt,
  formatBarkVtxoLockHolderLine,
  getBarkVtxoStateLabel,
} from '@/lib/bark/bark-vtxo-viewer-display'
import type { BarkMovementRow, BarkPendingAction, BarkVtxoRow } from '@/workers/bark-api'

interface BarkVtxoCardProps {
  row: BarkVtxoRow
  tipHeight: number | null
  networkMode: BarkBitcoinNetwork
  pendingActions?: readonly BarkPendingAction[]
  movements?: readonly BarkMovementRow[]
  emergencyExitPhaseLine?: string | null
  emergencyExitPhaseTitle?: string | null
  now?: Date
}

export function BarkVtxoCard({
  row,
  tipHeight,
  networkMode,
  pendingActions = [],
  movements = [],
  emergencyExitPhaseLine = null,
  emergencyExitPhaseTitle = null,
  now = new Date(),
}: BarkVtxoCardProps) {
  const lockHolderLine = formatBarkVtxoLockHolderLine(row, pendingActions, movements)
  const expiry = formatBarkVtxoExpiry({
    expiryHeight: row.expiryHeight,
    tipHeight,
    networkMode,
    now,
  })

  return (
    <DesignVtxoCard
      testId={`bark-vtxo-card-${row.id}`}
      amountTestId={`bark-vtxo-amount-${row.id}`}
      amountSats={row.amountSats}
      statusIcon={<BarkVtxoStateIcon state={row.state} />}
      statusLabel={getBarkVtxoStateLabel(row.state)}
      tags={
        row.registered ? (
          <DesignTag interactive={false} data-testid={`bark-vtxo-registered-${row.id}`}>
            Registered
          </DesignTag>
        ) : null
      }
      vtxoId={row.id}
      createdAtLabel={formatBarkVtxoCreatedAt(row.createdAtUnixSeconds)}
      expiresLabel={expiry.dateLabel ?? expiry.blocksLabel}
      expiryTestId={`bark-vtxo-expiry-${row.id}`}
      lockLine={lockHolderLine}
      lockLineTestId={`bark-vtxo-lock-holder-${row.id}`}
      emergencyExitPhaseLine={emergencyExitPhaseLine}
      emergencyExitPhaseTitle={emergencyExitPhaseTitle}
      emergencyExitTestId={`bark-vtxo-exit-phase-${row.id}`}
    />
  )
}
