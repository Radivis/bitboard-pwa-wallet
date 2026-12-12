import type { ComponentProps } from 'react'
import { DesignCard } from '@/components/design/DesignCard'
import { designTypeClassName } from '@/components/design/design-type'
import { cn } from '@/lib/shared/utils'

export function DifferenceCard({
  title,
  previousValue,
  nextValue,
  className,
  ...props
}: ComponentProps<typeof DesignCard> & {
  title: string
  previousValue: string
  nextValue: string
}) {
  return (
    <DesignCard className={cn('bg-[var(--design-status-warning-surface)]', className)} {...props}>
      <div className="flex flex-col gap-3 px-6 py-6">
        <h4 className={cn(designTypeClassName.metadata, 'text-center')}>{title}</h4>
        <div className="grid grid-cols-2 gap-4">
          <div className="min-w-0 space-y-1">
            <h5 className={designTypeClassName.metadata}>old</h5>
            <p className={cn(designTypeClassName.addresses, 'break-all')}>{previousValue}</p>
          </div>
          <div className="min-w-0 space-y-1">
            <h5 className={designTypeClassName.metadata}>new</h5>
            <p className={cn(designTypeClassName.addresses, 'break-all')}>{nextValue}</p>
          </div>
        </div>
      </div>
    </DesignCard>
  )
}
