import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Inbox } from 'lucide-react'
import { PageHeader } from '@/components/PageHeader'
import { DesignCard, DesignCardContent, DesignCardFooter, DesignCardHeader, DesignCardTitle } from '@/components/design/DesignCard'
import { DesignSwitch, type DesignSwitchOption } from '@/components/design/DesignSwitch'
import { designTypeClassName } from '@/components/design/design-type'
import { cn } from '@/lib/shared/utils'
import { ensureSchemaAndDataMigrated, getDatabase } from '@/db/database'
import { listInboxNotes, setInboxNoteReadAt } from '@/db/inbox-notes'
import { inboxKeys } from '@/db/query-keys'
import type { InboxNoteRow } from '@/db/schema'
import { INBOX_AUTHOR_LABEL } from '@/lib/inbox/product-notice-constants'
import { stripNoteInvisibleCharacters } from '@/lib/inbox/strip-note-invisible-characters'
import { visibleInboxCategories } from '@/lib/inbox/visible-inbox-categories'
import { useFeatureStore } from '@/stores/featureStore'

const noteBodyClassName =
  'whitespace-pre-wrap break-words design-type-regular text-[var(--design-text-card-description)]'

type InboxReadFilter = 'all' | 'unread' | 'read'
type NoteReadState = 'unread' | 'read'

const NOTICE_FILTER_OPTIONS: readonly DesignSwitchOption<InboxReadFilter>[] = [
  { value: 'all', label: 'All' },
  { value: 'unread', label: 'Unread' },
  { value: 'read', label: 'Read' },
]

const NOTE_READ_OPTIONS: readonly DesignSwitchOption<NoteReadState>[] = [
  { value: 'unread', label: 'Unread' },
  { value: 'read', label: 'Read' },
]

export function InboxPage() {
  const queryClient = useQueryClient()
  const announcementsEnabled = useFeatureStore((featureState) => featureState.isAnnouncementsEnabled)
  const categories = visibleInboxCategories(announcementsEnabled)
  const [readFilter, setReadFilter] = useState<InboxReadFilter>('unread')

  const inboxQuery = useQuery({
    queryKey: [...inboxKeys.notes, categories],
    queryFn: async () => {
      await ensureSchemaAndDataMigrated()
      const walletDb = getDatabase()
      return listInboxNotes(walletDb, categories)
    },
  })

  const notes = inboxQuery.data ?? []
  const visibleNotes = notes.filter((note) => noteMatchesReadFilter(note, readFilter))

  async function persistNoteReadState(note: InboxNoteRow, nextState: NoteReadState) {
    const alreadyRead = note.read_at != null
    if (nextState === 'read' && alreadyRead) return
    if (nextState === 'unread' && !alreadyRead) return
    await ensureSchemaAndDataMigrated()
    await setInboxNoteReadAt(
      getDatabase(),
      note.event_id,
      nextState === 'read' ? new Date().toISOString() : null,
    )
    await queryClient.invalidateQueries({ queryKey: inboxKeys.all })
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Inbox" icon={Inbox} />
      <DesignSwitch
        aria-label="Notice filter"
        value={readFilter}
        onValueChange={setReadFilter}
        options={NOTICE_FILTER_OPTIONS}
      />
      {inboxQuery.isPending ? (
        <p className="design-type-regular text-[var(--design-text-card-description)]">Loading notices…</p>
      ) : null}
      {!inboxQuery.isPending && notes.length === 0 ? (
        <p className="design-type-regular text-[var(--design-text-card-description)]">No notices yet.</p>
      ) : null}
      {!inboxQuery.isPending && notes.length > 0 && visibleNotes.length === 0 ? (
        <p className="design-type-regular text-[var(--design-text-card-description)]">
          {readFilter === 'read' ? 'No read notices.' : 'No unread notices.'}
        </p>
      ) : null}
      {visibleNotes.map((note) => (
        <NoticeCard
          key={note.event_id}
          note={note}
          onReadStateChange={(nextState) => {
            void persistNoteReadState(note, nextState)
          }}
        />
      ))}
    </div>
  )
}

function NoticeCard({
  note,
  onReadStateChange,
}: {
  note: InboxNoteRow
  onReadStateChange: (nextState: NoteReadState) => void
}) {
  const body = stripNoteInvisibleCharacters(note.content)
  const categoryLabel = noticeCategoryLabel(note.category)
  const createdLabel = new Date(note.created_at).toLocaleString()
  return (
    <DesignCard>
      <DesignCardHeader>
        <DesignCardTitle className="min-w-0 flex-wrap">
          <span>{categoryLabel}</span>
          <time dateTime={note.created_at}>{createdLabel}</time>
        </DesignCardTitle>
      </DesignCardHeader>
      <DesignCardContent className="pb-4">
        <p className={noteBodyClassName}>{body}</p>
      </DesignCardContent>
      <DesignCardFooter className="justify-between">
        <p className={cn(designTypeClassName.metadata, 'text-[var(--design-text-subdued)]')}>
          {INBOX_AUTHOR_LABEL}
        </p>
        <DesignSwitch
          aria-label={`Read state for ${categoryLabel} ${createdLabel}`}
          value={note.read_at == null ? 'unread' : 'read'}
          onValueChange={onReadStateChange}
          options={NOTE_READ_OPTIONS}
        />
      </DesignCardFooter>
    </DesignCard>
  )
}

function noteMatchesReadFilter(note: InboxNoteRow, readFilter: InboxReadFilter): boolean {
  if (readFilter === 'unread') return note.read_at == null
  if (readFilter === 'read') return note.read_at != null
  return true
}

function noticeCategoryLabel(category: string): string {
  if (category === 'security') return 'Security'
  if (category === 'announcement') return 'Announcement'
  return category
}
