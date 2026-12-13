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
              tags: [['t', 'bitcoin-codex-security']],
              content: 'keep',
            }),
            nostrEvent({
              id: wrongAuthorId,
              kind: 1,
              pubkey: eventId('d'),
              tags: [['t', 'bitcoin-codex-security']],
              content: 'stranger',
            }),
            nostrEvent({
              id: badSignatureId,
              kind: 1,
              tags: [['t', 'bitcoin-codex-security']],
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

  it('deletes notes and deletion requests from an author the allowlist no longer includes', async () => {
    walletDb = await createTestDatabase()
    const retiredPubkey = eventId('9')
    const currentNoteId = eventId('a')
    const retiredNoteId = eventId('b')
    const currentDeletionId = eventId('c')
    const retiredDeletionId = eventId('d')
    await insertInboxNote(walletDb, {
      eventId: currentNoteId,
      pubkey: AUTHOR,
      createdAt: RECEIVED_AT,
      content: 'still trusted',
      category: 'security',
      receivedAt: RECEIVED_AT,
    })
    await insertInboxNote(walletDb, {
      eventId: retiredNoteId,
      pubkey: retiredPubkey,
      createdAt: RECEIVED_AT,
      content: 'retired author',
      category: 'security',
      receivedAt: RECEIVED_AT,
    })
    await insertInboxDeletionRequest(walletDb, {
      eventId: currentDeletionId,
      pubkey: AUTHOR,
      eventJson: '{}',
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
      await insertInboxNote(walletDb, {
        eventId: eventIdForAuthor,
        pubkey,
        createdAt: RECEIVED_AT,
        content: 'dev author',
        category: 'security',
        receivedAt: RECEIVED_AT,
      })
    }
    await insertInboxNote(walletDb, {
      eventId: eventId('4'),
      pubkey: AUTHOR,
      createdAt: RECEIVED_AT,
      content: 'production author',
      category: 'security',
      receivedAt: RECEIVED_AT,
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
              tags: [['t', 'bitcoin-codex-security-test']],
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
              tags: [['t', 'bitcoin-codex-security']],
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
              tags: [['t', 'bitcoin-codex-security']],
              content: 'already here',
            }),
            nostrEvent({
              id: excludedId,
              kind: 1,
              tags: [['t', 'bitcoin-codex-security']],
              content: 'do not store',
            }),
            nostrEvent({
              id: freshId,
              kind: 1,
              tags: [['t', 'bitcoin-codex-security']],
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

  it('does not insert kind-1 notes or clear deletions when the kind-5 fetch fails', async () => {
    walletDb = await createTestDatabase()
    const deletionId = eventId('d')
    await insertInboxDeletionRequest(walletDb, {
      eventId: deletionId,
      pubkey: AUTHOR,
      eventJson: JSON.stringify({
        id: deletionId,
        pubkey: AUTHOR,
        kind: 5,
        tags: [['e', eventId('1')]],
        content: 'keep me',
        sig: 'ab',
        created_at: 1,
      }),
      receivedAt: RECEIVED_AT,
    })

    const result = await syncProductNotices({
      walletDb,
      announcementsEnabled: true,
      isDevBuild: false,
      receivedAt: RECEIVED_AT,
      verifyEvent: () => true,
      query: queryFrom(async (filter) => {
        if (filter.kinds.includes(5)) return { status: 'failed' }
        throw new Error('kind-1 query must not run')
      }),
    })

    expect(result).toBe('kind5-fetch-failed')
    const deletions = await walletDb.selectFrom('inbox_deletion_requests').selectAll().execute()
    expect(deletions).toHaveLength(1)
    const notes = await walletDb.selectFrom('inbox_notes').selectAll().execute()
    expect(notes).toEqual([])
  })

  it('stores a double-tagged note as a security notice when announcements are off', async () => {
    walletDb = await createTestDatabase()
    const noteId = eventId('7')
    const doubleTagged = nostrEvent({
      id: noteId,
      kind: 1,
      tags: [
        ['t', 'bitcoin-codex-security'],
        ['t', 'bitcoin-codex-announcement'],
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
})
