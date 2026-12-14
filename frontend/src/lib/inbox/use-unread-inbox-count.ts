import { useQuery } from '@tanstack/react-query'
import { ensureSchemaAndDataMigrated, getDatabase } from '@/db/database'
import { countUnreadInboxNotes } from '@/db/inbox-notes'
import { inboxKeys } from '@/db/query-keys'
import { visibleInboxCategories } from '@/lib/inbox/visible-inbox-categories'
import { useFeatureStore } from '@/stores/featureStore'

export function useUnreadInboxCount(): number {
  const announcementsEnabled = useFeatureStore((featureState) => featureState.isAnnouncementsEnabled)
  const securityNoticesEnabled = useFeatureStore(
    (featureState) => featureState.isSecurityNoticesEnabled,
  )
  const categories = visibleInboxCategories({ announcementsEnabled, securityNoticesEnabled })
  const unreadQuery = useQuery({
    queryKey: [...inboxKeys.unreadCount, categories],
    queryFn: async () => {
      await ensureSchemaAndDataMigrated()
      return countUnreadInboxNotes(getDatabase(), categories)
    },
  })
  return unreadQuery.data ?? 0
}
