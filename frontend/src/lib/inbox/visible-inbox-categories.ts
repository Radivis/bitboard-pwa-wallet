import type { ProductNoticeCategory } from '@/lib/inbox/classify-product-notice'

/** Categories the inbox lists and the unread badge counts. */
export function visibleInboxCategories(params: {
  announcementsEnabled: boolean
  securityNoticesEnabled: boolean
}): ProductNoticeCategory[] {
  const categories: ProductNoticeCategory[] = []
  if (params.securityNoticesEnabled) categories.push('security')
  if (params.announcementsEnabled) categories.push('announcement')
  return categories
}
