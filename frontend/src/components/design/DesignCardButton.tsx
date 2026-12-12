import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { Link } from '@tanstack/react-router'

import { designButtonMaxWidthClassName, designFocusClassName } from '@/components/design/design-classes'
import { designTypeClassName } from '@/components/design/design-type'
import { cn } from '@/lib/shared/utils'

type DesignCardButtonDestination =
  | '/'
  | '/wallet'
  | '/wallet/setup'
  | '/lab/blocks'
  | '/library'
  | '/guides'
  | '/guides/how-to-get-bitcoin'
  | '/guides/introduction'
  | '/guides/move-to-bitcoin-codex-com'
  | '/settings'

interface DesignCardButtonProps {
  to: DesignCardButtonDestination
  icon: LucideIcon
  children: ReactNode
  className?: string
}

/** Full-width Card-Button: elevation fill, per-state inner and outer shadows, and a leading icon. */
export function DesignCardButton({ to, icon: Icon, children, className }: DesignCardButtonProps) {
  return (
    <Link
      to={to}
      data-slot="design-card-button"
      className={cn(
        'design-ui mx-auto flex w-full items-center justify-center gap-1 rounded-[32px] px-6 py-3',
        designButtonMaxWidthClassName,
        designTypeClassName.largeButton,
        designFocusClassName,
        className,
      )}
    >
      <Icon className="size-6 shrink-0" aria-hidden />
      <span className="min-w-0 text-center">{children}</span>
    </Link>
  )
}
