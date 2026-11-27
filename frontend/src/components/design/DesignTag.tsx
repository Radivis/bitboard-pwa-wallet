import * as React from 'react'
import { Slot } from 'radix-ui'

import { cn } from '@/lib/shared/utils'
import { designFocusClassName } from '@/components/design/design-classes'
import { designTypeClassName } from '@/components/design/design-type'

const designTagClassName =
  `design-ui inline-flex h-6 shrink-0 items-center justify-center gap-1 overflow-hidden rounded-[12px] border border-[var(--design-tag-stroke)] bg-[var(--design-nav-background)] px-2 whitespace-nowrap text-[var(--design-text-regular)] [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 ${designTypeClassName.metadata}`

const designTagInteractiveClassName =
  'hover:bg-[var(--design-nav-background-hover)] active:bg-[var(--design-nav-background-active)]'

export function DesignTag({
  icon,
  asChild = false,
  interactive = true,
  className,
  children,
  ...props
}: React.ComponentProps<'span'> & {
  icon?: React.ReactNode
  asChild?: boolean
  /** Hover and active fills. Leave on when the tag navigates or otherwise responds to a press. */
  interactive?: boolean
}) {
  const Comp = asChild ? Slot.Root : 'span'

  return (
    <Comp
      data-slot="design-tag"
      className={cn(
        designTagClassName,
        interactive && designTagInteractiveClassName,
        designFocusClassName,
        className,
      )}
      {...props}
    >
      {asChild ? (
        children
      ) : (
        <>
          {icon}
          {children}
        </>
      )}
    </Comp>
  )
}
