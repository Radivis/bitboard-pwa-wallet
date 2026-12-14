import { useEffect, useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Inbox } from 'lucide-react'
import { PageHeader } from '@/components/PageHeader'
import { DesignCard, DesignCardContent, DesignCardFooter, DesignCardHeader, DesignCardTitle } from '@/components/design/DesignCard'
import { DesignSwitch, type DesignSwitchOption } from '@/components/design/DesignSwitch'
import { designTypeClassName } from '@/components/design/design-type'
import { cn } from '@/lib/shared/utils'
import { ensureSchemaAndDataMigrated, getDatabase } from '@/db/database'
import { listInboxNotes } from '@/db/inbox-notes'
import { inboxKeys } from '@/db/query-keys'
import type { InboxNoteRow } from '@/db/schema'
import { INBOX_AUTHOR_LABEL } from '@/lib/inbox/product-notice-constants'
import { stripNoteInvisibleCharacters } from '@/lib/inbox/strip-note-invisible-characters'
import { visibleInboxCategories } from '@/lib/inbox/visible-inbox-categories'
import { requestInboxNoteReadState } from '@/lib/inbox/request-inbox-note-read-state'
import { useFeatureStore } from '@/stores/featureStore'
import { useInboxStore, type InboxDownloadStatus } from '@/stores/inboxStore'

const noteBodyClassName =
  'whitespace-pre-wrap break-words design-type-regular text-[var(--design-text-card-description)]'

type InboxReadFilter = 'all' | 'unread' | 'read'
type InboxCategoryFilter = 'all' | 'announcement' | 'security'
type NoteReadState = 'unread' | 'read'

const NOTICE_FILTER_OPTIONS: readonly DesignSwitchOption<InboxReadFilter>[] = [
  { value: 'all', label: 'All' },
  { value: 'unread', label: 'Unread' },
  { value: 'read', label: 'Read' },
]

const NOTICE_TYPE_OPTIONS: readonly DesignSwitchOption<InboxCategoryFilter>[] = [
  { value: 'all', label: 'All' },
  { value: 'announcement', label: 'Announcement' },
  { value: 'security', label: 'Security' },
]

const NOTE_READ_OPTIONS: readonly DesignSwitchOption<NoteReadState>[] = [
  { value: 'unread', label: 'Unread' },
  { value: 'read', label: 'Read' },
]

export function InboxPage() {
  const queryClient = useQueryClient()
  const announcementsEnabled = useFeatureStore((featureState) => featureState.isAnnouncementsEnabled)
  const securityNoticesEnabled = useFeatureStore(
    (featureState) => featureState.isSecurityNoticesEnabled,
  )
  const categories = visibleInboxCategories({ announcementsEnabled, securityNoticesEnabled })
  const showNoticeTypeFilter =
    categories.includes('security') && categories.includes('announcement')
  const [readFilter, setReadFilter] = useState<InboxReadFilter>('unread')
  const [categoryFilter, setCategoryFilter] = useState<InboxCategoryFilter>('all')
  const activeCategoryFilter = showNoticeTypeFilter ? categoryFilter : 'all'
  const downloadStatus = useInboxStore((inboxState) => inboxState.downloadStatus)
  const readOverrides = useInboxStore((inboxState) => inboxState.readOverrides)
  const dropReadOverridesConfirmedBy = useInboxStore(
    (inboxState) => inboxState.dropReadOverridesConfirmedBy,
  )

  const inboxQuery = useQuery({
    queryKey: [...inboxKeys.notes, categories],
    queryFn: async () => {
      await ensureSchemaAndDataMigrated()
      const walletDb = getDatabase()
      return listInboxNotes(walletDb, categories)
    },
  })

  const notes = categories.length === 0 ? [] : (inboxQuery.data ?? [])
  const notesWithReadState = notes.map((note) => noteWithReadOverride(note, readOverrides))
  const visibleNotes = notesWithReadState.filter(
    (note) =>
      noteMatchesReadFilter(note, readFilter) && noteMatchesCategoryFilter(note, activeCategoryFilter),
  )

  useEffect(() => {
    if (inboxQuery.data == null) return
    dropReadOverridesConfirmedBy(inboxQuery.data)
  }, [dropReadOverridesConfirmedBy, inboxQuery.data])

  function requestNoteReadState(eventId: string, nextState: NoteReadState) {
    requestInboxNoteReadState({
      eventId,
      nextState,
      storedNotes: notes,
      invalidateInbox: () => queryClient.invalidateQueries({ queryKey: inboxKeys.all }),
    })
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Inbox" icon={Inbox} />
      {categories.length === 0 ? (
        <p className="design-type-regular text-[var(--design-text-card-description)]">
          Security notices and announcements are turned off under Settings → Features.
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          <NoticeFilterRow label="Status">
            <DesignSwitch
              aria-label="Status"
              value={readFilter}
              onValueChange={setReadFilter}
              options={NOTICE_FILTER_OPTIONS}
            />
          </NoticeFilterRow>
          {showNoticeTypeFilter ? (
            <NoticeFilterRow label="Category">
              <DesignSwitch
                aria-label="Category"
                value={categoryFilter}
                onValueChange={setCategoryFilter}
                options={NOTICE_TYPE_OPTIONS}
              />
            </NoticeFilterRow>
          ) : null}
        </div>
      )}
      {categories.length > 0 && inboxQuery.isPending ? (
        <p className="design-type-regular text-[var(--design-text-card-description)]">Loading notices…</p>
      ) : null}
      {categories.length > 0 && inboxQuery.isError ? (
        <p className="design-type-regular text-[var(--design-text-card-description)]">
          Notices could not be loaded.
        </p>
      ) : null}
      {categories.length > 0 && !inboxQuery.isPending && !inboxQuery.isError && notes.length === 0 ? (
        <p className="design-type-regular text-[var(--design-text-card-description)]">
          {emptyInboxMessage(downloadStatus)}
        </p>
      ) : null}
      {categories.length > 0 && !inboxQuery.isPending && notes.length > 0 && visibleNotes.length === 0 ? (
        <p className="design-type-regular text-[var(--design-text-card-description)]">
          {hiddenNotesMessage(readFilter, activeCategoryFilter)}
        </p>
      ) : null}
      {visibleNotes.map((note) => (
        <NoticeCard
          key={note.event_id}
          note={note}
          onReadStateChange={(nextState) => {
            requestNoteReadState(note.event_id, nextState)
          }}
        />
      ))}
    </div>
  )
}

function NoticeFilterRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <span className={cn(designTypeClassName.regular, 'text-[var(--design-text-regular)]')}>{label}</span>
      {children}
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

function emptyInboxMessage(downloadStatus: InboxDownloadStatus): string {
  if (downloadStatus === 'failed') return 'Notices could not be downloaded.'
  if (downloadStatus === 'checking') return 'Checking for notices…'
  return 'No notices yet.'
}

function noteWithReadOverride(
  note: InboxNoteRow,
  overrides: ReadonlyMap<string, string | null>,
): InboxNoteRow {
  if (!overrides.has(note.event_id)) return note
  const readAt = overrides.get(note.event_id) ?? null
  if (readAt === note.read_at) return note
  const displayed = { ...note }
  displayed.read_at = readAt
  return displayed
}

function noteMatchesReadFilter(note: InboxNoteRow, readFilter: InboxReadFilter): boolean {
  if (readFilter === 'unread') return note.read_at == null
  if (readFilter === 'read') return note.read_at != null
  return true
}

function noteMatchesCategoryFilter(note: InboxNoteRow, categoryFilter: InboxCategoryFilter): boolean {
  if (categoryFilter === 'all') return true
  return note.category === categoryFilter
}

function hiddenNotesMessage(readFilter: InboxReadFilter, categoryFilter: InboxCategoryFilter): string {
  if (categoryFilter === 'all' && readFilter === 'unread') return 'No unread notices.'
  if (categoryFilter === 'all' && readFilter === 'read') return 'No read notices.'
  const kind = categoryFilter === 'security' ? 'security' : 'announcement'
  if (readFilter === 'unread') return `No unread ${kind} notices.`
  if (readFilter === 'read') return `No read ${kind} notices.`
  return `No ${kind} notices.`
}

function noticeCategoryLabel(category: string): string {
  if (category === 'security') return 'Security'
  if (category === 'announcement') return 'Announcement'
  return category
}
