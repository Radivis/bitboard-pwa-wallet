import { ensureSchemaAndDataMigrated, getDatabase } from '@/db/database'
import { setInboxNoteReadAt } from '@/db/inbox-notes'
import { useInboxStore } from '@/stores/inboxStore'

type NoteReadState = 'unread' | 'read'

type StoredInboxNoteReadAt = {
  event_id: string
  read_at: string | null
}

const readWriteTails = new Map<string, Promise<void>>()

/** Shows the new read state immediately, then saves it. Writes for one note stay in order. */
export function requestInboxNoteReadState(params: {
  eventId: string
  nextState: NoteReadState
  storedNotes: readonly StoredInboxNoteReadAt[]
  invalidateInbox: () => Promise<void>
}): void {
  const inboxStore = useInboxStore.getState()
  const currentReadAt = currentNoteReadAt(params.eventId, params.storedNotes, inboxStore.readOverrides)
  const alreadyRead = currentReadAt != null
  if (params.nextState === 'read' && alreadyRead) return
  if (params.nextState === 'unread' && !alreadyRead) return
  const readAt = params.nextState === 'read' ? new Date().toISOString() : null
  inboxStore.stageReadOverride(params.eventId, readAt)
  enqueueNoteReadWrite(params.eventId, () => saveNoteReadState(params.eventId, readAt, params.invalidateInbox))
}

async function saveNoteReadState(
  eventId: string,
  readAt: string | null,
  invalidateInbox: () => Promise<void>,
): Promise<void> {
  try {
    await ensureSchemaAndDataMigrated()
    await setInboxNoteReadAt(getDatabase(), eventId, readAt)
    await invalidateInbox()
  } catch (writeError) {
    console.error('Could not update notice read state:', writeError)
    const overrides = useInboxStore.getState().readOverrides
    if (overrides.get(eventId) !== readAt) return
    useInboxStore.getState().dropReadOverride(eventId)
  }
}

function currentNoteReadAt(
  eventId: string,
  storedNotes: readonly StoredInboxNoteReadAt[],
  overrides: ReadonlyMap<string, string | null>,
): string | null {
  if (overrides.has(eventId)) return overrides.get(eventId) ?? null
  return storedNotes.find((note) => note.event_id === eventId)?.read_at ?? null
}

function enqueueNoteReadWrite(eventId: string, write: () => Promise<void>) {
  const previous = readWriteTails.get(eventId) ?? Promise.resolve()
  const next = previous.catch(() => undefined).then(write)
  readWriteTails.set(eventId, next)
}
