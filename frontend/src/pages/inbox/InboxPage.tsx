import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Inbox } from 'lucide-react'
import { PageHeader } from '@/components/PageHeader'
import { DesignCard, DesignCardContent, DesignCardFooter, DesignCardHeader, DesignCardTitle } from '@/components/design/DesignCard'
import { designTypeClassName } from '@/components/design/design-type'
import { cn } from '@/lib/shared/utils'
import { ensureSchemaAndDataMigrated, getDatabase } from '@/db/database'
import { listInboxNotes, markInboxNotesRead } from '@/db/inbox-notes'
import { inboxKeys } from '@/db/query-keys'
import type { InboxNoteRow } from '@/db/schema'
import { INBOX_AUTHOR_LABEL } from '@/lib/inbox/product-notice-constants'
import { stripNoteInvisibleCharacters } from '@/lib/inbox/strip-note-invisible-characters'
import type { ProductNoticeCategory } from '@/lib/inbox/classify-product-notice'
import { useFeatureStore } from '@/stores/featureStore'

const noteBodyClassName =
  'whitespace-pre-wrap break-words design-type-regular text-[var(--design-text-card-description)]'

export function InboxPage() {
  const announcementsEnabled = useFeatureStore((featureState) => featureState.isAnnouncementsEnabled)
  const categories: ProductNoticeCategory[] = announcementsEnabled
    ? ['security', 'announcement']
    : ['security']

  const inboxQuery = useQuery({
    queryKey: [...inboxKeys.notes, categories],
    queryFn: async () => {
      await ensureSchemaAndDataMigrated()
      const walletDb = getDatabase()
      return listInboxNotes(walletDb, categories)
    },
  })

  const notes = inboxQuery.data
  useEffect(() => {
    if (notes == null) return
    const unreadIds = notes.filter((note) => note.read_at == null).map((note) => note.event_id)
    if (unreadIds.length === 0) return
    void markInboxNotesRead(getDatabase(), unreadIds, new Date().toISOString())
  }, [notes])

  return (
    <div className="space-y-6">
      <PageHeader title="Inbox" icon={Inbox} />
      {inboxQuery.isPending ? (
        <p className="design-type-regular text-[var(--design-text-card-description)]">Loading notices…</p>
      ) : null}
      {!inboxQuery.isPending && notes?.length === 0 ? (
        <p className="design-type-regular text-[var(--design-text-card-description)]">No notices yet.</p>
      ) : null}
      {notes?.map((note) => (
        <NoticeCard key={note.event_id} note={note} />
      ))}
    </div>
  )
}

function NoticeCard({ note }: { note: InboxNoteRow }) {
  const body = stripNoteInvisibleCharacters(note.content)
  return (
    <DesignCard>
      <DesignCardHeader>
        <DesignCardTitle className="min-w-0 flex-wrap">
          <span>{noticeCategoryLabel(note.category)}</span>
          <time dateTime={note.created_at}>{new Date(note.created_at).toLocaleString()}</time>
        </DesignCardTitle>
      </DesignCardHeader>
      <DesignCardContent className="pb-4">
        <p className={noteBodyClassName}>{body}</p>
      </DesignCardContent>
      <DesignCardFooter>
        <p className={cn(designTypeClassName.metadata, 'text-[var(--design-text-subdued)]')}>
          {INBOX_AUTHOR_LABEL}
        </p>
      </DesignCardFooter>
    </DesignCard>
  )
}

function noticeCategoryLabel(category: string): string {
  if (category === 'security') return 'Security'
  if (category === 'announcement') return 'Announcement'
  return category
}
