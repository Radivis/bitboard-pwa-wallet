import type { Kysely } from 'kysely'
import { afterEach, describe, expect, it } from 'vitest'
import { countUnreadInboxNotes, flagInboxNotesRetracted, insertInboxNote, setInboxNoteReadAt } from '@/db/inbox-notes'
import type { Database } from '@/db/schema'
import { createTestDatabase } from '@/db/test-helpers'

const RECEIVED_AT = '2026-12-13T12:00:00.000Z'
const AUTHOR = 'a'.repeat(64)

describe('inbox note read state', () => {
  let walletDb: Kysely<Database>

  afterEach(async () => {
    if (walletDb) await walletDb.destroy()
  })

  it('counts unread notes in the requested categories and ignores retracted rows', async () => {
    walletDb = await createTestDatabase()
    await insertNote('1', 'security')
    await insertNote('2', 'security')
    await setInboxNoteReadAt(walletDb, eventId('2'), '2026-12-13T12:01:00.000Z')
    await insertNote('3', 'security')
    await flagInboxNotesRetracted(walletDb, [eventId('3')])
    await insertNote('4', 'announcement')

    expect(await countUnreadInboxNotes(walletDb, ['security'])).toBe(1)
    expect(await countUnreadInboxNotes(walletDb, ['security', 'announcement'])).toBe(2)
    expect(await countUnreadInboxNotes(walletDb, [])).toBe(0)
  })

  it('keeps the first read timestamp and clears it when marked unread', async () => {
    walletDb = await createTestDatabase()
    await insertNote('1', 'security')
    const firstReadAt = '2026-12-13T12:01:00.000Z'
    await setInboxNoteReadAt(walletDb, eventId('1'), firstReadAt)
    await setInboxNoteReadAt(walletDb, eventId('1'), '2026-12-13T13:00:00.000Z')

    const readNote = await walletDb
      .selectFrom('inbox_notes')
      .select(['read_at'])
      .where('event_id', '=', eventId('1'))
      .executeTakeFirstOrThrow()
    expect(readNote.read_at).toBe(firstReadAt)

    await setInboxNoteReadAt(walletDb, eventId('1'), null)
    const unreadNote = await walletDb
      .selectFrom('inbox_notes')
      .select(['read_at'])
      .where('event_id', '=', eventId('1'))
      .executeTakeFirstOrThrow()
    expect(unreadNote.read_at).toBeNull()
  })

  async function insertNote(seed: string, category: 'security' | 'announcement') {
    await insertInboxNote(walletDb, {
      eventId: eventId(seed),
      pubkey: AUTHOR,
      createdAt: RECEIVED_AT,
      content: seed,
      category,
      receivedAt: RECEIVED_AT,
    })
  }
})

function eventId(seed: string): string {
  return seed.repeat(64).slice(0, 64)
}
