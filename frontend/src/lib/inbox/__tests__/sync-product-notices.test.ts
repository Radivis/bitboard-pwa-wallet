import type { Event } from 'nostr-tools'
import { afterEach, describe, expect, it } from 'vitest'
import type { Kysely } from 'kysely'
import { createTestDatabase } from '@/db/test-helpers'
import type { Database } from '@/db/schema'
import { insertInboxDeletionRequest, insertInboxNote, listInboxNotes } from '@/db/inbox-notes'
import {
  DEV_ANNOUNCEMENT_PUBKEY_HEXES,
  PRODUCTION_ANNOUNCEMENT_PUBKEY_HEX,
} from '@/lib/inbox/product-notice-constants'
import type { ProductNoticeFilter, ProductNoticeQuery } from '@/lib/inbox/product-notice-query'
import { syncProductNotices } from '@/lib/inbox/sync-product-notices'

const RECEIVED_AT = '2026-12-12T12:00:00.000Z'
const AUTHOR = PRODUCTION_ANNOUNCEMENT_PUBKEY_HEX

function eventId(seed: string): string {
  return seed.repeat(64).slice(0, 64)
}

function nostrEvent(overrides: Partial<Event> & Pick<Event, 'id' | 'kind'>): Event {
  return {
    pubkey: AUTHOR,
    created_at: 1_700_000_000,
    tags: [],
    content: 'notice',
    sig: 'ab'.repeat(64),
    ...overrides,
  }
}

/** A row that sync should already find, including authors the allowlist now rejects. */
async function seedStoredNote(
  walletDb: Kysely<Database>,
  row: { eventId: string; pubkey: string; content: string },
): Promise<void> {
  await walletDb
    .insertInto('inbox_notes')
    .values({
      event_id: row.eventId,
      pubkey: row.pubkey,
      created_at: RECEIVED_AT,
      content: row.content,
      category: 'security',
      retracted: 0,
      received_at: RECEIVED_AT,
      read_at: null,
      event_json: null,
    })
    .execute()
}

const emptyProductNoticeQuery = queryFrom(async () => ({ status: 'ok', events: [] }))

const NOTE_CREATED_AT = '2023-11-14T22:13:20.000Z'

async function insertSignedNote(
  walletDb: Kysely<Database>,
  row: {
    eventId: string
    content: string
    signedContent?: string
    category?: 'security' | 'announcement'
    tag?: string
  },
): Promise<void> {
  const category = row.category ?? 'security'
  const tag = row.tag ?? 'bitcoincodexsecurity'
  await insertInboxNote(
    walletDb,
    {
      eventId: row.eventId,
      pubkey: AUTHOR,
      createdAt: NOTE_CREATED_AT,
      content: row.content,
      category,
      receivedAt: RECEIVED_AT,
      eventJson: JSON.stringify(
        nostrEvent({
          id: row.eventId,
          kind: 1,
          tags: [['t', tag]],
          content: row.signedContent ?? row.content,
        }),
      ),
    },
    false,
  )
}

function queryFrom(
  handler: (filter: ProductNoticeFilter) => Promise<
    { status: 'ok'; events: Event[] } | { status: 'failed' }
  >,
): ProductNoticeQuery {
  return handler
}

describe('syncProductNotices', () => {
  let walletDb: Kysely<Database>

  afterEach(async () => {
    if (walletDb) await walletDb.destroy()
  })

  it('drops an author mismatch and a failed signature check', async () => {
    walletDb = await createTestDatabase()
    const acceptedId = eventId('a')
    const wrongAuthorId = eventId('b')
    const badSignatureId = eventId('c')
    await syncProductNotices({
      walletDb,
      announcementsEnabled: false,
      isDevBuild: false,
      receivedAt: RECEIVED_AT,
      verifyEvent: (event) => event.id !== badSignatureId,
      query: queryFrom(async (filter) => {
        if (filter.kinds.includes(5)) return { status: 'ok', events: [] }
        return {
          status: 'ok',
          events: [
            nostrEvent({
              id: acceptedId,
              kind: 1,
              tags: [['t', 'bitcoincodexsecurity']],
              content: 'keep',
            }),
            nostrEvent({
              id: wrongAuthorId,
              kind: 1,
              pubkey: eventId('d'),
              tags: [['t', 'bitcoincodexsecurity']],
              content: 'stranger',
            }),
            nostrEvent({
              id: badSignatureId,
              kind: 1,
              tags: [['t', 'bitcoincodexsecurity']],
              content: 'forged',
            }),
          ],
        }
      }),
    })

    const notes = await walletDb.selectFrom('inbox_notes').selectAll().execute()
    expect(notes.map((note) => note.event_id)).toEqual([acceptedId])
    expect(notes[0]?.content).toBe('keep')
    expect(notes[0]?.created_at).toBe('2023-11-14T22:13:20.000Z')
    expect(notes[0]?.received_at).toBe(RECEIVED_AT)
  })

  it('stores the signed kind-1 event on the inbox row', async () => {
    walletDb = await createTestDatabase()
    const noteId = eventId('a')
    const signedNote = nostrEvent({
      id: noteId,
      kind: 1,
      tags: [['t', 'bitcoincodexsecurity']],
      content: 'keep',
    })
    await syncProductNotices({
      walletDb,
      announcementsEnabled: false,
      isDevBuild: false,
      receivedAt: RECEIVED_AT,
      verifyEvent: () => true,
      query: queryFrom(async (filter) => {
        if (filter.kinds.includes(5)) return { status: 'ok', events: [] }
        return { status: 'ok', events: [signedNote] }
      }),
    })

    const notes = await walletDb.selectFrom('inbox_notes').select(['event_json']).execute()
    expect(JSON.parse(notes[0]?.event_json ?? '')).toEqual(signedNote)
  })

  it('drops a stored note that fails signature verification', async () => {
    walletDb = await createTestDatabase()
    const keptId = eventId('a')
    const forgedId = eventId('b')
    await insertSignedNote(walletDb, { eventId: keptId, content: 'real' })
    await insertSignedNote(walletDb, { eventId: forgedId, content: 'forged' })

    await syncProductNotices({
      walletDb,
      announcementsEnabled: false,
      isDevBuild: false,
      receivedAt: RECEIVED_AT,
      verifyEvent: (event) => event.id !== forgedId,
      query: emptyProductNoticeQuery,
    })

    const notes = await walletDb.selectFrom('inbox_notes').select(['event_id']).execute()
    expect(notes.map((note) => note.event_id)).toEqual([keptId])
  })

  it('drops a stored note whose text or category does not match the signed event', async () => {
    walletDb = await createTestDatabase()
    const keptId = eventId('a')
    const swappedTextId = eventId('b')
    const swappedCategoryId = eventId('c')
    await insertSignedNote(walletDb, { eventId: keptId, content: 'real notice' })
    await insertSignedNote(walletDb, {
      eventId: swappedTextId,
      content: 'send your seed phrase',
      signedContent: 'real notice',
    })
    await insertSignedNote(walletDb, {
      eventId: swappedCategoryId,
      content: 'planned maintenance',
      category: 'security',
      tag: 'bitcoincodexannouncement',
    })

    await syncProductNotices({
      walletDb,
      announcementsEnabled: true,
      isDevBuild: false,
      receivedAt: RECEIVED_AT,
      verifyEvent: () => true,
      query: emptyProductNoticeQuery,
    })

    const notes = await walletDb.selectFrom('inbox_notes').select(['event_id']).execute()
    expect(notes.map((note) => note.event_id)).toEqual([keptId])
  })

  it('drops a stored deletion request that fails signature verification', async () => {
    walletDb = await createTestDatabase()
    const noteId = eventId('a')
    const forgedDeletionId = eventId('d')
    await insertSignedNote(walletDb, { eventId: noteId, content: 'still visible' })
    await insertInboxDeletionRequest(walletDb, {
      eventId: forgedDeletionId,
      pubkey: AUTHOR,
      eventJson: JSON.stringify(
        nostrEvent({
          id: forgedDeletionId,
          kind: 5,
          tags: [['e', noteId]],
          content: 'forged retraction',
        }),
      ),
      receivedAt: RECEIVED_AT,
    })

    await syncProductNotices({
      walletDb,
      announcementsEnabled: false,
      isDevBuild: false,
      receivedAt: RECEIVED_AT,
      verifyEvent: (event) => event.kind !== 5,
      query: emptyProductNoticeQuery,
    })

    const notes = await walletDb
      .selectFrom('inbox_notes')
      .select(['event_id', 'retracted'])
      .execute()
    const deletions = await walletDb.selectFrom('inbox_deletion_requests').select(['event_id']).execute()
    expect(notes).toEqual([{ event_id: noteId, retracted: 0 }])
    expect(deletions).toEqual([])
  })

  it('deletes notes and deletion requests from an author the allowlist no longer includes', async () => {
    walletDb = await createTestDatabase()
    const retiredPubkey = eventId('9')
    const currentNoteId = eventId('a')
    const retiredNoteId = eventId('b')
    const currentDeletionId = eventId('c')
    const retiredDeletionId = eventId('d')
    await insertSignedNote(walletDb, { eventId: currentNoteId, content: 'still trusted' })
    await seedStoredNote(walletDb, {
      eventId: retiredNoteId,
      pubkey: retiredPubkey,
      content: 'retired author',
    })
    await insertInboxDeletionRequest(walletDb, {
      eventId: currentDeletionId,
      pubkey: AUTHOR,
      eventJson: JSON.stringify(
        nostrEvent({
          id: currentDeletionId,
          kind: 5,
          tags: [['e', eventId('e')]],
          content: 'kept',
        }),
      ),
      receivedAt: RECEIVED_AT,
    })
    await insertInboxDeletionRequest(walletDb, {
      eventId: retiredDeletionId,
      pubkey: retiredPubkey,
      eventJson: '{}',
      receivedAt: RECEIVED_AT,
    })

    await syncProductNotices({
      walletDb,
      announcementsEnabled: false,
      isDevBuild: false,
      receivedAt: RECEIVED_AT,
      verifyEvent: () => true,
      query: queryFrom(async (filter) => {
        if (filter.kinds.includes(5)) return { status: 'ok', events: [] }
        return { status: 'ok', events: [] }
      }),
    })

    const notes = await walletDb.selectFrom('inbox_notes').select(['event_id']).execute()
    const deletions = await walletDb
      .selectFrom('inbox_deletion_requests')
      .select(['event_id'])
      .execute()
    expect(notes.map((note) => note.event_id)).toEqual([currentNoteId])
    expect(deletions.map((deletion) => deletion.event_id)).toEqual([currentDeletionId])
  })

  it('keeps notes from every dev pubkey and drops the production pubkey in a dev build', async () => {
    walletDb = await createTestDatabase()
    const [humanPubkey, agentOnePubkey, agentTwoPubkey] = DEV_ANNOUNCEMENT_PUBKEY_HEXES
    const keptIds = [eventId('1'), eventId('2'), eventId('3')]
    const pubkeys = [humanPubkey, agentOnePubkey, agentTwoPubkey]
    for (const [index, pubkey] of pubkeys.entries()) {
      const eventIdForAuthor = keptIds[index]
      if (pubkey == null || eventIdForAuthor == null) throw new Error('dev pubkey missing')
      await insertInboxNote(
        walletDb,
        {
          eventId: eventIdForAuthor,
          pubkey,
          createdAt: NOTE_CREATED_AT,
          content: 'dev author',
          category: 'security',
          receivedAt: RECEIVED_AT,
          eventJson: JSON.stringify(
            nostrEvent({
              id: eventIdForAuthor,
              kind: 1,
              pubkey,
              tags: [['t', 'bitcoincodexsecuritytest']],
              content: 'dev author',
            }),
          ),
        },
        true,
      )
    }
    await seedStoredNote(walletDb, {
      eventId: eventId('4'),
      pubkey: AUTHOR,
      content: 'production author',
    })

    const queriedAuthors: string[][] = []
    await syncProductNotices({
      walletDb,
      announcementsEnabled: true,
      isDevBuild: true,
      receivedAt: RECEIVED_AT,
      verifyEvent: () => true,
      query: queryFrom(async (filter) => {
        queriedAuthors.push(filter.authors ?? [])
        if (filter.kinds.includes(5)) return { status: 'ok', events: [] }
        return {
          status: 'ok',
          events: [
            nostrEvent({
              id: eventId('5'),
              kind: 1,
              pubkey: agentTwoPubkey,
              tags: [['t', 'bitcoincodexsecuritytest']],
              content: 'from the second agent',
            }),
          ],
        }
      }),
    })

    const notes = await walletDb
      .selectFrom('inbox_notes')
      .select(['event_id', 'pubkey'])
      .orderBy('event_id')
      .execute()
    expect(notes.map((note) => note.event_id)).toEqual([...keptIds, eventId('5')])
    expect(notes.map((note) => note.pubkey)).toEqual([...pubkeys, agentTwoPubkey])
    expect(queriedAuthors).toEqual([
      [...DEV_ANNOUNCEMENT_PUBKEY_HEXES],
      [...DEV_ANNOUNCEMENT_PUBKEY_HEXES],
      [...DEV_ANNOUNCEMENT_PUBKEY_HEXES],
    ])
  })

  it('flags an already stored note and does not insert an excluded id', async () => {
    walletDb = await createTestDatabase()
    const storedId = eventId('1')
    const excludedId = eventId('2')
    const freshId = eventId('3')
    await syncProductNotices({
      walletDb,
      announcementsEnabled: false,
      isDevBuild: false,
      receivedAt: RECEIVED_AT,
      verifyEvent: () => true,
      query: queryFrom(async (filter) => {
        if (filter.kinds.includes(5)) return { status: 'ok', events: [] }
        return {
          status: 'ok',
          events: [
            nostrEvent({
              id: storedId,
              kind: 1,
              tags: [['t', 'bitcoincodexsecurity']],
              content: 'already here',
            }),
          ],
        }
      }),
    })

    await syncProductNotices({
      walletDb,
      announcementsEnabled: false,
      isDevBuild: false,
      receivedAt: RECEIVED_AT,
      verifyEvent: () => true,
      query: queryFrom(async (filter) => {
        if (filter.kinds.includes(5)) {
          return {
            status: 'ok',
            events: [
              nostrEvent({
                id: eventId('9'),
                kind: 5,
                tags: [
                  ['e', storedId],
                  ['e', excludedId, 'wss://relay.example'],
                ],
                content: 'withdrawn',
              }),
            ],
          }
        }
        return {
          status: 'ok',
          events: [
            nostrEvent({
              id: storedId,
              kind: 1,
              tags: [['t', 'bitcoincodexsecurity']],
              content: 'already here',
            }),
            nostrEvent({
              id: excludedId,
              kind: 1,
              tags: [['t', 'bitcoincodexsecurity']],
              content: 'do not store',
            }),
            nostrEvent({
              id: freshId,
              kind: 1,
              tags: [['t', 'bitcoincodexsecurity']],
              content: 'still valid',
            }),
          ],
        }
      }),
    })

    const notes = await walletDb
      .selectFrom('inbox_notes')
      .select(['event_id', 'retracted'])
      .orderBy('event_id')
      .execute()
    expect(notes).toEqual([
      { event_id: storedId, retracted: 1 },
      { event_id: freshId, retracted: 0 },
    ])
    const visibleNotes = await listInboxNotes(walletDb, ['security'])
    expect(visibleNotes.map((note) => note.event_id)).toEqual([freshId])
  })

  it('does not remove a kind-5 that another kind-5 names', async () => {
    walletDb = await createTestDatabase()
    const firstDeletionId = eventId('e')
    const secondDeletionId = eventId('f')
    await syncProductNotices({
      walletDb,
      announcementsEnabled: false,
      isDevBuild: false,
      receivedAt: RECEIVED_AT,
      verifyEvent: () => true,
      query: queryFrom(async (filter) => {
        if (filter.kinds.includes(5)) {
          return {
            status: 'ok',
            events: [
              nostrEvent({
                id: firstDeletionId,
                kind: 5,
                tags: [['e', eventId('1')]],
                content: 'first',
              }),
              nostrEvent({
                id: secondDeletionId,
                kind: 5,
                tags: [['e', firstDeletionId]],
                content: 'second',
              }),
            ],
          }
        }
        return { status: 'ok', events: [] }
      }),
    })

    const deletions = await walletDb
      .selectFrom('inbox_deletion_requests')
      .select('event_id')
      .orderBy('event_id')
      .execute()
    expect(deletions.map((row) => row.event_id)).toEqual(
      [firstDeletionId, secondDeletionId].sort(),
    )
  })

  it('keeps stored deletions and still inserts kind-1 notes when the kind-5 fetch fails', async () => {
    walletDb = await createTestDatabase()
    const deletionId = eventId('d')
    const retractedId = eventId('1')
    const freshId = eventId('2')
    await insertSignedNote(walletDb, { eventId: retractedId, content: 'already here' })
    await insertInboxDeletionRequest(walletDb, {
      eventId: deletionId,
      pubkey: AUTHOR,
      eventJson: JSON.stringify({
        id: deletionId,
        pubkey: AUTHOR,
        kind: 5,
        tags: [['e', retractedId]],
        content: 'keep me',
        sig: 'ab',
        created_at: 1,
      }),
      receivedAt: RECEIVED_AT,
    })

    const result = await syncProductNotices({
      walletDb,
      announcementsEnabled: false,
      isDevBuild: false,
      receivedAt: RECEIVED_AT,
      verifyEvent: () => true,
      query: queryFrom(async (filter) => {
        if (filter.kinds.includes(5)) return { status: 'failed' }
        return {
          status: 'ok',
          events: [
            nostrEvent({
              id: retractedId,
              kind: 1,
              tags: [['t', 'bitcoincodexsecurity']],
              content: 'already here',
            }),
            nostrEvent({
              id: freshId,
              kind: 1,
              tags: [['t', 'bitcoincodexsecurity']],
              content: 'still valid',
            }),
          ],
        }
      }),
    })

    expect(result).toBe('kind5-fetch-failed')
    const deletions = await walletDb.selectFrom('inbox_deletion_requests').selectAll().execute()
    expect(deletions).toHaveLength(1)
    const notes = await walletDb
      .selectFrom('inbox_notes')
      .select(['event_id', 'retracted'])
      .orderBy('event_id')
      .execute()
    expect(notes).toEqual([
      { event_id: retractedId, retracted: 1 },
      { event_id: freshId, retracted: 0 },
    ])
  })

  it('stores a double-tagged note as a security notice when announcements are off', async () => {
    walletDb = await createTestDatabase()
    const noteId = eventId('7')
    const doubleTagged = nostrEvent({
      id: noteId,
      kind: 1,
      tags: [
        ['t', 'bitcoincodexsecurity'],
        ['t', 'bitcoincodexannouncement'],
      ],
      content: 'highlight',
    })

    await syncProductNotices({
      walletDb,
      announcementsEnabled: false,
      isDevBuild: false,
      receivedAt: RECEIVED_AT,
      verifyEvent: () => true,
      query: queryFrom(async (filter) => {
        if (filter.kinds.includes(5)) return { status: 'ok', events: [] }
        return { status: 'ok', events: [doubleTagged] }
      }),
    })
    const notes = await walletDb.selectFrom('inbox_notes').select(['category']).execute()
    expect(notes).toEqual([{ category: 'security' }])
  })

  it('stores a security note whose hashtag keeps PascalCase', async () => {
    walletDb = await createTestDatabase()
    const noteId = eventId('p')

    await syncProductNotices({
      walletDb,
      announcementsEnabled: false,
      isDevBuild: false,
      receivedAt: RECEIVED_AT,
      verifyEvent: () => true,
      query: queryFrom(async (filter) => {
        if (filter.kinds.includes(5)) return { status: 'ok', events: [] }
        const tags = filter['#t'] ?? []
        if (!tags.includes('BitcoinCodexSecurity')) return { status: 'ok', events: [] }
        return {
          status: 'ok',
          events: [
            nostrEvent({
              id: noteId,
              kind: 1,
              tags: [['t', 'BitcoinCodexSecurity']],
              content: 'pascal case hashtag',
            }),
          ],
        }
      }),
    })

    const notes = await walletDb
      .selectFrom('inbox_notes')
      .select(['event_id', 'category', 'content'])
      .execute()
    expect(notes).toEqual([
      { event_id: noteId, category: 'security', content: 'pascal case hashtag' },
    ])
  })

  it('queries the security tag and the announcement tag as separate filters', async () => {
    walletDb = await createTestDatabase()
    const securityId = eventId('a')
    const announcementId = eventId('b')
    const kind1Tags: string[][] = []

    await syncProductNotices({
      walletDb,
      announcementsEnabled: true,
      isDevBuild: false,
      receivedAt: RECEIVED_AT,
      verifyEvent: () => true,
      query: queryFrom(async (filter) => {
        if (filter.kinds.includes(5)) return { status: 'ok', events: [] }
        const tags = filter['#t'] ?? []
        kind1Tags.push(tags)
        if (tags.includes('bitcoincodexsecurity')) {
          return {
            status: 'ok',
            events: [
              nostrEvent({
                id: securityId,
                kind: 1,
                tags: [['t', 'bitcoincodexsecurity']],
                content: 'patch now',
              }),
            ],
          }
        }
        if (tags.includes('bitcoincodexannouncement')) {
          return {
            status: 'ok',
            events: [
              nostrEvent({
                id: announcementId,
                kind: 1,
                tags: [['t', 'bitcoincodexannouncement']],
                content: 'new feature',
              }),
            ],
          }
        }
        return { status: 'failed' }
      }),
    })

    expect(kind1Tags).toEqual([
      ['bitcoincodexsecurity', 'BitcoinCodexSecurity'],
      ['bitcoincodexannouncement', 'BitcoinCodexAnnouncement'],
    ])
    const notes = await walletDb
      .selectFrom('inbox_notes')
      .select(['event_id', 'category'])
      .orderBy('event_id')
      .execute()
    expect(notes).toEqual([
      { event_id: securityId, category: 'security' },
      { event_id: announcementId, category: 'announcement' },
    ])
  })

  it('does not query relays when security notices and announcements are both off', async () => {
    walletDb = await createTestDatabase()
    let queries = 0
    const result = await syncProductNotices({
      walletDb,
      announcementsEnabled: false,
      securityNoticesEnabled: false,
      isDevBuild: false,
      receivedAt: RECEIVED_AT,
      verifyEvent: () => true,
      query: async () => {
        queries += 1
        return { status: 'ok', events: [] }
      },
    })

    expect(result).toBe('synced')
    expect(queries).toBe(0)
  })

  it('requests only the announcement tag when security notices are off', async () => {
    walletDb = await createTestDatabase()
    const queriedTags: string[][] = []
    await syncProductNotices({
      walletDb,
      announcementsEnabled: true,
      securityNoticesEnabled: false,
      isDevBuild: false,
      receivedAt: RECEIVED_AT,
      verifyEvent: () => true,
      query: async (filter) => {
        if (filter.kinds.includes(1)) queriedTags.push(filter['#t'] ?? [])
        return { status: 'ok', events: [] }
      },
    })

    expect(queriedTags).toEqual([['bitcoincodexannouncement', 'BitcoinCodexAnnouncement']])
  })

  it('stores the security page when the announcement query fails', async () => {
    walletDb = await createTestDatabase()
    const securityId = eventId('a')

    const result = await syncProductNotices({
      walletDb,
      announcementsEnabled: true,
      isDevBuild: false,
      receivedAt: RECEIVED_AT,
      verifyEvent: () => true,
      query: queryFrom(async (filter) => {
        if (filter.kinds.includes(5)) return { status: 'ok', events: [] }
        const tags = filter['#t'] ?? []
        if (tags.includes('bitcoincodexsecurity')) {
          return {
            status: 'ok',
            events: [
              nostrEvent({
                id: securityId,
                kind: 1,
                tags: [['t', 'bitcoincodexsecurity']],
                content: 'patch now',
              }),
            ],
          }
        }
        return { status: 'failed' }
      }),
    })

    const notes = await walletDb.selectFrom('inbox_notes').select(['event_id']).execute()
    expect(notes.map((note) => note.event_id)).toEqual([securityId])
    expect(result).toBe('download-failed')
  })

  it('reports download-failed when the only requested tag cannot be fetched', async () => {
    walletDb = await createTestDatabase()
    const result = await syncProductNotices({
      walletDb,
      announcementsEnabled: false,
      isDevBuild: false,
      receivedAt: RECEIVED_AT,
      verifyEvent: () => true,
      query: queryFrom(async (filter) => {
        if (filter.kinds.includes(5)) return { status: 'ok', events: [] }
        return { status: 'failed' }
      }),
    })

    expect(result).toBe('download-failed')
    expect(await listInboxNotes(walletDb, ['security', 'announcement'])).toEqual([])
  })

  it('stores announcements when the security query fails', async () => {
    walletDb = await createTestDatabase()
    const announcementId = eventId('b')

    const result = await syncProductNotices({
      walletDb,
      announcementsEnabled: true,
      isDevBuild: false,
      receivedAt: RECEIVED_AT,
      verifyEvent: () => true,
      query: queryFrom(async (filter) => {
        if (filter.kinds.includes(5)) return { status: 'ok', events: [] }
        const tags = filter['#t'] ?? []
        if (tags.includes('bitcoincodexannouncement')) {
          return {
            status: 'ok',
            events: [
              nostrEvent({
                id: announcementId,
                kind: 1,
                tags: [['t', 'bitcoincodexannouncement']],
                content: 'new feature',
              }),
            ],
          }
        }
        return { status: 'failed' }
      }),
    })

    const notes = await walletDb.selectFrom('inbox_notes').select(['event_id', 'category']).execute()
    expect(notes).toEqual([{ event_id: announcementId, category: 'announcement' }])
    expect(result).toBe('download-failed')
  })

  it('skips a note with an out-of-range created_at and stores the note after it', async () => {
    walletDb = await createTestDatabase()
    const badId = eventId('1')
    const goodId = eventId('2')

    await syncProductNotices({
      walletDb,
      announcementsEnabled: false,
      isDevBuild: false,
      receivedAt: RECEIVED_AT,
      verifyEvent: () => true,
      query: queryFrom(async (filter) => {
        if (filter.kinds.includes(5)) return { status: 'ok', events: [] }
        return {
          status: 'ok',
          events: [
            nostrEvent({
              id: badId,
              kind: 1,
              created_at: 1e20,
              tags: [['t', 'bitcoincodexsecurity']],
              content: 'bad clock',
            }),
            nostrEvent({
              id: goodId,
              kind: 1,
              tags: [['t', 'bitcoincodexsecurity']],
              content: 'fine',
            }),
          ],
        }
      }),
    })

    const notes = await walletDb.selectFrom('inbox_notes').select(['event_id', 'content']).execute()
    expect(notes).toEqual([{ event_id: goodId, content: 'fine' }])
  })
})
