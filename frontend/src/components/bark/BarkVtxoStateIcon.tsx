import { BanknoteX, Coins, Lock, SquareArrowRightExit, type LucideIcon } from 'lucide-react'

import { cn } from '@/lib/shared/utils'
import type { BarkVtxoState } from '@/workers/bark-api'

function stateIcon(state: BarkVtxoState): LucideIcon {
  switch (state) {
    case 'spendable':
      return Coins
    case 'locked':
      return Lock
    case 'spent':
      return BanknoteX
    case 'exited':
      return SquareArrowRightExit
  }
}

interface BarkVtxoStateIconProps {
  state: BarkVtxoState
  className?: string
}

export function BarkVtxoStateIcon({ state, className }: BarkVtxoStateIconProps) {
  const Icon = stateIcon(state)
  return <Icon aria-hidden className={cn('shrink-0', className)} />
}
