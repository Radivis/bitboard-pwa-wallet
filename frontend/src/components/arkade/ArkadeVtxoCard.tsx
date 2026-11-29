import { DesignVtxoCard } from '@/components/design/DesignVtxoCard'
import { DesignTag } from '@/components/design/DesignTag'
import { ArkadeVtxoClassificationIcon } from '@/components/arkade/ArkadeVtxoClassificationIcon'
import {
  formatArkadeVtxoDateTime,
  formatArkadeVtxoUnilateralExitPhaseLine,
  getArkadeVtxoClassificationLabel,
  getArkadeVtxoFlagChipLabel,
  getArkadeVtxoFlagChips,
} from '@/lib/arkade/arkade-vtxo-viewer-display'
import type { ArkadeVtxoExitPhase, ArkadeVtxoRowBase } from '@/workers/arkade-api'

interface ArkadeVtxoCardProps {
  row: ArkadeVtxoRowBase
  unilateralExitPhase?: ArkadeVtxoExitPhase
}

export function ArkadeVtxoCard({ row, unilateralExitPhase }: ArkadeVtxoCardProps) {
  const flagChips = getArkadeVtxoFlagChips(row)

  return (
    <DesignVtxoCard
      testId={`arkade-vtxo-card-${row.id}`}
      amountTestId={`arkade-vtxo-amount-${row.id}`}
      amountSats={row.amountSats}
      statusIcon={<ArkadeVtxoClassificationIcon classification={row.classification} />}
      statusLabel={getArkadeVtxoClassificationLabel(row.classification)}
      tags={
        flagChips.length === 0
          ? null
          : flagChips.map((chip) => (
              <DesignTag key={chip} interactive={false}>
                {getArkadeVtxoFlagChipLabel(chip)}
              </DesignTag>
            ))
      }
      vtxoId={row.id}
      createdAtLabel={formatArkadeVtxoDateTime(row.createdAt)}
      expiresLabel={formatArkadeVtxoDateTime(row.expiresAt)}
      emergencyExitPhaseLine={formatArkadeVtxoUnilateralExitPhaseLine(unilateralExitPhase)}
      emergencyExitTestId={`arkade-vtxo-unilateral-exit-phase-${row.id}`}
    />
  )
}
