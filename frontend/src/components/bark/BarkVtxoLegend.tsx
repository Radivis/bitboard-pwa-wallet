import { BarkVtxoStateIcon } from '@/components/bark/BarkVtxoStateIcon'
import {
  DesignCard,
  DesignCardContent,
  DesignCardHeader,
  DesignCardTitle,
} from '@/components/design/DesignCard'
import { DesignTag } from '@/components/design/DesignTag'
import { getBarkVtxoStateLabel } from '@/lib/bark/bark-vtxo-viewer-display'
import { BARK_VTXO_STATES, type BarkVtxoState } from '@/workers/bark-api'

const BARK_VTXO_STATE_DESCRIPTIONS: Record<BarkVtxoState, string> = {
  spendable: 'Available to send, refresh, or exit.',
  locked:
    'Held by another operation, so it cannot be selected until that operation finishes or is cancelled.',
  spent: 'Forfeited in a round or a send, and no longer part of the Bark balance.',
  exited:
    'Taken on-chain through an emergency exit, and no longer part of the Bark balance. The server will not use it even before the on-chain coins are claimed.',
}

const BARK_VTXO_REGISTERED_DESCRIPTION =
  "The Bark server has this coin's id and its signed exit chain, so that it can be recovered. Recovery means restoring this wallet from the Bark server. The tag stays once that has happened."

export function BarkVtxoLegend() {
  return (
    <DesignCard data-testid="bark-vtxo-legend">
      <DesignCardHeader>
        <DesignCardTitle>Legend</DesignCardTitle>
      </DesignCardHeader>
      <DesignCardContent className="gap-4">
        {BARK_VTXO_STATES.map((state) => (
          <div key={state} className="flex items-start gap-3">
            <span className="inline-flex h-6 shrink-0 items-center">
              <BarkVtxoStateIcon state={state} className="size-6" />
            </span>
            <div>
              <p className="design-type-emphasis">{getBarkVtxoStateLabel(state)}</p>
              <p className="design-type-regular text-[var(--design-text-card-description)]">
                {BARK_VTXO_STATE_DESCRIPTIONS[state]}
              </p>
            </div>
          </div>
        ))}
        <div className="flex items-start gap-3">
          <DesignTag interactive={false}>Registered</DesignTag>
          <p className="design-type-regular text-[var(--design-text-card-description)]">
            {BARK_VTXO_REGISTERED_DESCRIPTION}
          </p>
        </div>
      </DesignCardContent>
    </DesignCard>
  )
}
