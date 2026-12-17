import { DesignPagination } from '@/components/design/DesignPagination'
import { cn } from '@/lib/shared/utils'

/** Default when `pageSize` is omitted. Lab views should pass sizes from `lab-paginated-queries`. */
const CARD_PAGINATION_DEFAULT_PAGE_SIZE = 20

export type CardPaginationProps = {
  /** Max items per page; navigator hidden when totalCount <= pageSize. */
  pageSize?: number
  totalCount: number
  /** Zero-based page index. */
  pageIndex: number
  onPageChange: (pageIndex: number) => void
  children: React.ReactNode
  className?: string
  /** Accessible name for the page trigger and the page list. */
  ariaLabel?: string
  /** Where the page controls sit relative to the page content. */
  controlsPlacement?: 'top' | 'bottom'
  /** Adds 16px between bottom controls and the content. Top controls stay closer to the list. */
  showDivider?: boolean
}

export function CardPagination({
  pageSize = CARD_PAGINATION_DEFAULT_PAGE_SIZE,
  totalCount,
  pageIndex,
  onPageChange,
  children,
  className,
  ariaLabel = 'Page',
  controlsPlacement = 'bottom',
  showDivider = true,
}: CardPaginationProps) {
  if (totalCount <= pageSize) {
    return <div className={className}>{children}</div>
  }

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize))
  const safePageIndex = Math.min(Math.max(0, pageIndex), totalPages - 1)
  const separatesBottomControls = controlsPlacement === 'bottom' && showDivider
  const controls = (
    <div className="flex flex-wrap items-center justify-center">
      <DesignPagination
        page={safePageIndex + 1}
        totalPages={totalPages}
        ariaLabel={ariaLabel}
        onPageChange={(page) => onPageChange(page - 1)}
      />
    </div>
  )

  return (
    <div
      className={cn(
        separatesBottomControls ? 'flex flex-col gap-4' : 'space-y-3',
        className,
      )}
    >
      {controlsPlacement === 'top' ? controls : null}
      {children}
      {controlsPlacement === 'bottom' ? controls : null}
    </div>
  )
}
