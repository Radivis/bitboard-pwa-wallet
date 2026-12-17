import { designTypeClassName } from '@/components/design/design-type'
import { cn } from '@/lib/shared/utils'

/** Visible badge text. `null` means the count is hidden. */
function formatUnreadCount(unreadCount: number): string | null {
  if (!Number.isFinite(unreadCount) || unreadCount < 1) return null
  if (unreadCount > 99) return '99+'
  return String(Math.trunc(unreadCount))
}

export function DesignCount({
  unreadCount,
  className,
}: {
  unreadCount: number
  className?: string
}) {
  const label = formatUnreadCount(unreadCount)
  if (label == null) return null
  return (
    <span
      data-slot="design-count"
      className={cn(
        designTypeClassName.metadata,
        'inline-flex items-center justify-center rounded-[20px] border border-[var(--design-status-warning-stroke)] bg-[var(--design-status-warning-surface)] px-1 text-[var(--design-status-warning-foreground)]',
        className,
      )}
      aria-label={`${Math.trunc(unreadCount)} unread`}
    >
      <span aria-hidden="true">{label}</span>
    </span>
  )
}
