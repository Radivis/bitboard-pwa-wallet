import type { ReactNode } from 'react'

export const labTransactionCardGridCellClassName =
  'block h-full min-w-0 w-full rounded-[20px] outline-none'

/**
 * Equal columns. The 22rem floor decides how many fit, then 1fr shares the row.
 * A parent narrower than 22rem keeps a single column.
 */
export function LabTransactionCardGrid({
  surface = 'raised',
  children,
}: {
  /** `page` lowers the card fill, because these rows sit on the page. */
  surface?: 'page' | 'raised'
  children: ReactNode
}) {
  return (
    <div
      data-lab-card-surface={surface === 'page' ? 'page' : undefined}
      className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,22rem),1fr))] gap-3"
    >
      {children}
    </div>
  )
}
