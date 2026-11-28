import * as React from 'react'

import { designTypeClassName } from '@/components/design/design-type'
import { cn } from '@/lib/shared/utils'

export type DesignCardCornerSize = 'small' | 'regular' | 'large'

export const designCardCornerSizeClassName: Record<DesignCardCornerSize, string> = {
  small: 'rounded-[20px]',
  regular: 'rounded-[32px]',
  large: 'rounded-[44px]',
}

export function DesignCard({
  className,
  elevation = 1,
  cornerSize = 'regular',
  ...props
}: React.ComponentProps<'div'> & {
  elevation?: 1 | 2
  cornerSize?: DesignCardCornerSize
}) {
  return (
    <div
      data-slot="design-card"
      data-elevation={elevation}
      data-corner-size={cornerSize}
      className={cn(
        'design-ui flex flex-col gap-0 bg-[var(--design-surface-card)] text-[var(--design-text-card-title)] shadow-[var(--design-card-shadow)]',
        designCardCornerSizeClassName[cornerSize],
        className,
      )}
      {...props}
    />
  )
}

export function DesignCardHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="design-card-header" className={cn('flex flex-col gap-1.5 px-6 pt-6', className)} {...props} />
}

export function DesignCardTitle({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="design-card-title"
      className={cn('flex items-center gap-2', designTypeClassName.emphasis, className)}
      {...props}
    />
  )
}

export function DesignCardDescription({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="design-card-description"
      className={cn(designTypeClassName.regular, 'text-[var(--design-text-card-description)]', className)}
      {...props}
    />
  )
}

export function DesignCardContent({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="design-card-content" className={cn('flex flex-col gap-0 px-6 pt-4 pb-6', className)} {...props} />
}

export function DesignCardFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="design-card-footer"
      className={cn('flex flex-wrap items-center gap-2 px-6 pb-6', className)}
      {...props}
    />
  )
}
