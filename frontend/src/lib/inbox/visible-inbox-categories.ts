import type { ProductNoticeCategory } from '@/lib/inbox/classify-product-notice'

/** Categories the inbox lists and the unread badge counts. */
export function visibleInboxCategories(announcementsEnabled: boolean): ProductNoticeCategory[] {
  if (announcementsEnabled) return ['security', 'announcement']
  return ['security']
}
