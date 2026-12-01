import { ArkadeVtxoClassificationIcon } from '@/components/arkade/ArkadeVtxoClassificationIcon'
import {
  DesignCard,
  DesignCardContent,
  DesignCardHeader,
  DesignCardTitle,
} from '@/components/design/DesignCard'
import { DesignTag } from '@/components/design/DesignTag'
import {
  ARKADE_VTXO_CLASSIFICATIONS,
  getArkadeVtxoClassificationLabel,
  getArkadeVtxoFlagChipLabel,
} from '@/lib/arkade/arkade-vtxo-viewer-display'
import type { ArkadeVtxoFlagChip } from '@/lib/arkade/arkade-vtxo-viewer-display'
import type { ArkadeVtxoClassification } from '@/workers/arkade-api'

const ARKADE_VTXO_FLAG_CHIPS: readonly ArkadeVtxoFlagChip[] = [
  'preconfirmed',
  'recoverable',
  'unrolled',
  'swept',
  'spent',
]

const ARKADE_VTXO_CLASSIFICATION_DESCRIPTIONS: Record<ArkadeVtxoClassification, string> = {
  pre_confirmed: 'The operator has not confirmed this coin in a round yet.',
  confirmed: 'Settled in a round and available off-chain.',
  recoverable_settleable:
    'Swept, or below the dust limit, so it can be settled back into the wallet now.',
  recoverable_pending_operator_sweep:
    'Expired and still waiting for the operator to sweep it before it can be settled.',
  pending_recovery_due_to_expired_signer:
    'Created by an operator signer that has expired, so it needs recovery.',
  exiting: 'Published on-chain and not spent yet.',
  finalized: 'Spent or swept, and not one of the earlier cases, so it is no longer an active coin.',
}

const ARKADE_VTXO_FLAG_DESCRIPTIONS: Record<ArkadeVtxoFlagChip, string> = {
  preconfirmed: 'The round has not confirmed this coin yet.',
  recoverable: 'The operator can still settle this coin.',
  unrolled: 'An emergency exit has published this coin on-chain.',
  swept: 'The operator has swept this coin.',
  spent: 'This coin has been spent.',
}

export function ArkadeVtxoLegend() {
  return (
    <DesignCard data-testid="arkade-vtxo-legend">
      <DesignCardHeader>
        <DesignCardTitle>Legend</DesignCardTitle>
      </DesignCardHeader>
      <DesignCardContent className="gap-4">
        {ARKADE_VTXO_CLASSIFICATIONS.map((classification) => (
          <div key={classification} className="flex items-start gap-3">
            <span className="inline-flex h-6 shrink-0 items-center">
              <ArkadeVtxoClassificationIcon classification={classification} className="size-6" />
            </span>
            <div>
              <p className="design-type-emphasis">
                {getArkadeVtxoClassificationLabel(classification)}
              </p>
              <p className="design-type-regular text-[var(--design-text-card-description)]">
                {ARKADE_VTXO_CLASSIFICATION_DESCRIPTIONS[classification]}
              </p>
            </div>
          </div>
        ))}
        {ARKADE_VTXO_FLAG_CHIPS.map((chip) => (
          <div key={chip} className="flex items-start gap-3">
            <DesignTag interactive={false}>{getArkadeVtxoFlagChipLabel(chip)}</DesignTag>
            <p className="design-type-regular text-[var(--design-text-card-description)]">
              {ARKADE_VTXO_FLAG_DESCRIPTIONS[chip]}
            </p>
          </div>
        ))}
      </DesignCardContent>
    </DesignCard>
  )
}
