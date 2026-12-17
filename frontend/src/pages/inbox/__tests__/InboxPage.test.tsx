import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { InboxPage } from '@/pages/inbox/InboxPage'
import { renderWithProviders } from '@/test-utils/test-providers'
import { useFeatureStore } from '@/stores/featureStore'
import { useInboxStore } from '@/stores/inboxStore'

const CREATED_AT = '2026-12-12T12:00:00.000Z'
const UNREAD_ID = 'a'.repeat(64)
const READ_ID = 'c'.repeat(64)

type NoteFixture = {
  event_id: string
  pubkey: string
  created_at: string
  content: string
  category: 'security' | 'announcement'
  retracted: number
  received_at: string
  read_at: string | null
}

const inboxState = vi.hoisted(() => ({
  notes: [] as NoteFixture[],
  failList: false,
  readWriteGate: null as Promise<void> | null,
}))

const setInboxNoteReadAt = vi.hoisted(() =>
  vi.fn(async (_walletDb: unknown, eventId: string, readAt: string | null) => {
    if (inboxState.readWriteGate) await inboxState.readWriteGate
    const note = inboxState.notes.find((entry) => entry.event_id === eventId)
    if (note == null) return
    if (readAt != null && note.read_at != null) return
    note.read_at = readAt
  }),
)

vi.mock('@/db/storage-adapter', () => ({
  sqliteStorage: {
    getItem: async () => null,
    setItem: async () => undefined,
    removeItem: async () => undefined,
  },
}))

vi.mock('@/db/database', () => ({
  ensureSchemaAndDataMigrated: async () => undefined,
  getDatabase: () => ({}),
}))

vi.mock('@/db/inbox-notes', () => ({
  listInboxNotes: async () => {
    if (inboxState.failList) throw new Error('database unavailable')
    return inboxState.notes.map((note) => ({ ...note }))
  },
  setInboxNoteReadAt,
}))

function noteFixture(
  eventId: string,
  content: string,
  readAt: string | null,
  category: 'security' | 'announcement' = 'security',
): NoteFixture {
  return {
    event_id: eventId,
    pubkey: 'b'.repeat(64),
    created_at: CREATED_AT,
    content,
    category,
    retracted: 0,
    received_at: CREATED_AT,
    read_at: readAt,
  }
}

describe('InboxPage', () => {
  beforeEach(() => {
    setInboxNoteReadAt.mockClear()
    inboxState.notes = [noteFixture(UNREAD_ID, 'rotate keys', null)]
    inboxState.failList = false
    inboxState.readWriteGate = null
    useInboxStore.setState({ downloadStatus: 'idle', readOverrides: new Map() })
    useFeatureStore.setState({
      isAnnouncementsEnabled: false,
      isSecurityNoticesEnabled: true,
    })
  })

  it('titles each note with its category and time, and puts the author in metadata', async () => {
    renderWithProviders(<InboxPage />)

    expect(await screen.findByText('rotate keys')).toBeInTheDocument()
    const title = document.querySelector('[data-slot="design-card-title"]')
    expect(title).toHaveTextContent('Security')
    expect(title).toHaveTextContent(new Date(CREATED_AT).toLocaleString())
    expect(document.querySelector('time')).toHaveAttribute('datetime', CREATED_AT)

    const author = screen.getByText('Bitcoin Codex')
    const footer = author.closest('[data-slot="design-card-footer"]')
    expect(author.className).toContain('design-type-metadata')
    expect(title).not.toContainElement(author)
    expect(footer).toContainElement(author)
    expect(footer).toHaveClass('justify-between')
    expect(footer).toContainElement(screen.getByRole('group', { name: /Read state for Security/ }))
    expect(setInboxNoteReadAt).not.toHaveBeenCalled()
  })

  it('defaults to unread and shows a read note only from All or Read', async () => {
    const user = userEvent.setup()
    inboxState.notes = [
      noteFixture(UNREAD_ID, 'rotate keys', null),
      noteFixture(READ_ID, 'already read', '2026-12-12T13:00:00.000Z'),
    ]
    renderWithProviders(<InboxPage />)

    expect(await screen.findByText('rotate keys')).toBeInTheDocument()
    expect(screen.queryByText('already read')).not.toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Status' })).toBeInTheDocument()
    expect(screen.getByText('Status')).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Category' })).not.toBeInTheDocument()

    const filter = screen.getByRole('group', { name: 'Status' })
    await user.click(within(filter).getByRole('button', { name: 'All' }))
    expect(screen.getByText('already read')).toBeInTheDocument()

    await user.click(within(filter).getByRole('button', { name: 'Read' }))
    expect(screen.queryByText('rotate keys')).not.toBeInTheDocument()
    expect(screen.getByText('already read')).toBeInTheDocument()
  })

  it('says when the selected filter has no notes', async () => {
    const user = userEvent.setup()
    inboxState.notes = [noteFixture(READ_ID, 'already read', '2026-12-12T13:00:00.000Z')]
    renderWithProviders(<InboxPage />)

    expect(await screen.findByText('No unread notices.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Read' }))
    expect(screen.queryByText('No unread notices.')).not.toBeInTheDocument()
    expect(screen.getByText('already read')).toBeInTheDocument()
  })

  it('writes a read timestamp and clears it from the note switch', async () => {
    const user = userEvent.setup()
    renderWithProviders(<InboxPage />)

    const card = (await screen.findByText('rotate keys')).closest('[data-slot="design-card"]')
    if (!(card instanceof HTMLElement)) throw new Error('notice card missing')
    await user.click(within(card).getByRole('button', { name: 'Read' }))

    expect(setInboxNoteReadAt).toHaveBeenCalledWith({}, UNREAD_ID, expect.stringMatching(/^\d{4}-/))
    expect(await screen.findByText('No unread notices.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'All' }))
    const readCard = screen.getByText('rotate keys').closest('[data-slot="design-card"]')
    if (!(readCard instanceof HTMLElement)) throw new Error('notice card missing')
    await user.click(within(readCard).getByRole('button', { name: 'Unread' }))

    expect(setInboxNoteReadAt).toHaveBeenLastCalledWith({}, UNREAD_ID, null)
    expect(await screen.findByRole('button', { name: 'Unread', pressed: true })).toBeInTheDocument()
  })

  it('applies a second read toggle that happens before the first write finishes', async () => {
    const user = userEvent.setup()
    let releaseReadWrite: () => void = () => undefined
    inboxState.readWriteGate = new Promise((resolve) => {
      releaseReadWrite = resolve
    })
    renderWithProviders(<InboxPage />)

    const card = (await screen.findByText('rotate keys')).closest('[data-slot="design-card"]')
    if (!(card instanceof HTMLElement)) throw new Error('notice card missing')
    await user.click(screen.getByRole('button', { name: 'All' }))
    await user.click(within(card).getByRole('button', { name: 'Read' }))
    expect(within(card).getByRole('button', { name: 'Read', pressed: true })).toBeInTheDocument()

    await user.click(within(card).getByRole('button', { name: 'Unread' }))
    expect(within(card).getByRole('button', { name: 'Unread', pressed: true })).toBeInTheDocument()
    expect(setInboxNoteReadAt).toHaveBeenCalledTimes(1)

    releaseReadWrite()
    await waitFor(() => {
      expect(setInboxNoteReadAt).toHaveBeenCalledTimes(2)
    })
    expect(setInboxNoteReadAt).toHaveBeenLastCalledWith({}, UNREAD_ID, null)
  })

  it('says there are no notices after a finished download', async () => {
    inboxState.notes = []
    useInboxStore.getState().reportDownloadFinished(false)
    renderWithProviders(<InboxPage />)

    expect(await screen.findByText('No notices yet.')).toBeInTheDocument()
  })

  it('says it is checking while a download is still running and the list is empty', async () => {
    inboxState.notes = []
    useInboxStore.getState().reportDownloadChecking()
    renderWithProviders(<InboxPage />)

    expect(await screen.findByText('Checking for notices…')).toBeInTheDocument()
    expect(screen.queryByText('No notices yet.')).not.toBeInTheDocument()
  })

  it('says the download failed instead of claiming there are no notices', async () => {
    inboxState.notes = []
    useInboxStore.getState().reportDownloadFinished(true)
    renderWithProviders(<InboxPage />)

    expect(await screen.findByText('Notices could not be downloaded.')).toBeInTheDocument()
    expect(screen.queryByText('No notices yet.')).not.toBeInTheDocument()
  })

  it('says notices could not be loaded when the query fails', async () => {
    inboxState.notes = []
    inboxState.failList = true
    renderWithProviders(<InboxPage />)

    expect(await screen.findByText('Notices could not be loaded.')).toBeInTheDocument()
    expect(screen.queryByText('No notices yet.')).not.toBeInTheDocument()
  })

  it('says both notice features are off and hides the list', async () => {
    useFeatureStore.setState({
      isSecurityNoticesEnabled: false,
      isAnnouncementsEnabled: false,
    })
    renderWithProviders(<InboxPage />)

    expect(
      await screen.findByText(
        'Security notices and announcements are turned off under Settings → Features.',
      ),
    ).toBeInTheDocument()
    expect(screen.queryByText('rotate keys')).not.toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Status' })).not.toBeInTheDocument()
  })

  it('filters by announcement or security when announcements are on', async () => {
    const user = userEvent.setup()
    useFeatureStore.setState({ isAnnouncementsEnabled: true })
    inboxState.notes = [
      noteFixture(UNREAD_ID, 'rotate keys', null, 'security'),
      noteFixture(READ_ID, 'conference', null, 'announcement'),
    ]
    renderWithProviders(<InboxPage />)

    expect(await screen.findByText('rotate keys')).toBeInTheDocument()
    expect(screen.getByText('conference')).toBeInTheDocument()
    const typeFilter = screen.getByRole('group', { name: 'Category' })
    const statusLabel = screen.getByText('Status')
    const categoryLabel = screen.getByText('Category')
    expect(statusLabel.parentElement).not.toBe(categoryLabel.parentElement)
    expect(statusLabel.parentElement).toContainElement(screen.getByRole('group', { name: 'Status' }))
    expect(categoryLabel.parentElement).toContainElement(typeFilter)
    expect(within(typeFilter).getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true')

    await user.click(within(typeFilter).getByRole('button', { name: 'Security' }))
    expect(screen.getByText('rotate keys')).toBeInTheDocument()
    expect(screen.queryByText('conference')).not.toBeInTheDocument()

    await user.click(within(typeFilter).getByRole('button', { name: 'Announcement' }))
    expect(screen.queryByText('rotate keys')).not.toBeInTheDocument()
    expect(screen.getByText('conference')).toBeInTheDocument()
  })
})
