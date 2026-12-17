import * as React from 'react'

import { designTagChromeClassName } from '@/components/design/DesignTag'
import { cn } from '@/lib/shared/utils'

/** A tag that does not respond to hover, press, or focus. */
export function DesignBadge({
  icon,
  className,
  children,
  ...props
}: React.ComponentProps<'span'> & {
  icon?: React.ReactNode
}) {
  return (
    <span data-slot="design-badge" className={cn(designTagChromeClassName, className)} {...props}>
      {icon}
      {children}
    </span>
  )
}
