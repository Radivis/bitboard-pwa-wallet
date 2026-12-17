import type { ReactNode } from 'react'
import { designButtonGroupClassName } from '@/components/design/design-classes'
import { cn } from '@/lib/shared/utils'

/** Centers the buttons at the bottom of a setup card. */
export function SetupCardActions({ children }: { children: ReactNode }) {
  return (
    <div data-slot="setup-card-actions" className={cn(designButtonGroupClassName, 'gap-4')}>
      {children}
    </div>
  )
}
