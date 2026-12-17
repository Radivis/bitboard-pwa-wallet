import type { Kysely } from 'kysely'
import type { Event } from 'nostr-tools'
import { classifyProductNotice, deletionTargetIds } from '@/lib/inbox/classify-product-notice'
import { nostrTagsFromUnknown, parseNostrTags, type NostrTag } from '@/lib/inbox/nostr-tag'
import {
  KIND1_MAX_PAGES,
  KIND1_PAGE_LIMIT,
  announcementPubkeyHexes,
  productNoticeTagNames,
  productNoticeTagsForSync,
  relayTagSpellings,
} from '@/lib/inbox/product-notice-constants'
import type { ProductNoticeFilter, ProductNoticeQuery } from '@/lib/inbox/product-notice-query'
import { stripNoteInvisibleCharacters } from '@/lib/inbox/strip-note-invisible-characters'
import type { Database } from '@/db/schema'
import {
  deleteInboxDeletionRequestsByEventId,
  deleteInboxNotesByEventId,
  deleteInboxRowsFromRetiredAuthors,
  flagInboxNotesRetracted,
  insertInboxDeletionRequest,
  insertInboxNote,
  listInboxDeletionRequests,
} from '@/db/inbox-notes'
import {
  canonicalStoredEvent,
  isoTimestampFromUnixSeconds,
  storedKind1NoteIsVerified,
  storedKind5RequestIsVerified,
} from '@/lib/inbox/stored-inbox-event'

export type SyncProductNoticesResult = 'synced' | 'kind5-fetch-failed' | 'download-failed'

export async function syncProductNotices(params: {
  walletDb: Kysely<Database>
  announcementsEnabled: boolean
  /** Omitted means on, matching the settings default. */
  securityNoticesEnabled?: boolean
  isDevBuild: boolean
  query: ProductNoticeQuery
  verifyEvent: (event: Event) => boolean
  receivedAt: string
}): Promise<SyncProductNoticesResult> {
  const securityNoticesEnabled = params.securityNoticesEnabled !== false
  if (!securityNoticesEnabled && !params.announcementsEnabled) return 'synced'

  const allowedPubkeys = announcementPubkeyHexes(params.isDevBuild)
  await deleteInboxRowsFromRetiredAuthors(params.walletDb, allowedPubkeys)
  await deleteUnverifiedInboxRows(params.walletDb, params.isDevBuild, params.verifyEvent)

  const kind5Result = await params.query({
    kinds: [5],
    authors: [...allowedPubkeys],
  })
  if (kind5Result.status === 'ok') {
    for (const event of kind5Result.events) {
      if (!isTrustedKind5(event, allowedPubkeys, params.verifyEvent)) continue
      await insertInboxDeletionRequest(params.walletDb, {
        eventId: event.id,
        pubkey: event.pubkey,
        eventJson: JSON.stringify(canonicalStoredEvent(event)),
        receivedAt: params.receivedAt,
      })
    }
  }

  const excludeIds = await flagRetractedNotes(params.walletDb)
  const kind1FetchFailed = await insertKind1Notes({
    walletDb: params.walletDb,
    query: params.query,
    verifyEvent: params.verifyEvent,
    allowedPubkeys,
    announcementsEnabled: params.announcementsEnabled,
    securityNoticesEnabled,
    isDevBuild: params.isDevBuild,
    excludeIds,
    receivedAt: params.receivedAt,
  })
  if (kind1FetchFailed) return 'download-failed'
  return kind5Result.status === 'failed' ? 'kind5-fetch-failed' : 'synced'
}

function isTrustedKind5(
  event: Event,
  allowedPubkeys: readonly string[],
  verifyEvent: (event: Event) => boolean,
): boolean {
  if (event.kind !== 5) return false
  if (!allowedPubkeys.includes(event.pubkey)) return false
  return verifyEvent(event)
}

async function flagRetractedNotes(walletDb: Kysely<Database>): Promise<Set<string>> {
  const deletionRequests = await listInboxDeletionRequests(walletDb)
  const excludeIds = new Set<string>()
  for (const deletionRequest of deletionRequests) {
    const tags = tagsFromDeletionJson(deletionRequest.event_json)
    for (const eventId of deletionTargetIds(tags)) {
      excludeIds.add(eventId)
    }
  }
  await flagInboxNotesRetracted(walletDb, [...excludeIds])
  return excludeIds
}

function tagsFromDeletionJson(eventJson: string): NostrTag[] {
  try {
    const parsed: unknown = JSON.parse(eventJson)
    if (parsed == null || typeof parsed !== 'object' || !('tags' in parsed)) return []
    return nostrTagsFromUnknown(parsed.tags) ?? []
  } catch {
    return []
  }
}

type Kind1SyncParams = {
  walletDb: Kysely<Database>
  query: ProductNoticeQuery
  verifyEvent: (event: Event) => boolean
  allowedPubkeys: readonly string[]
  announcementsEnabled: boolean
  securityNoticesEnabled: boolean
  isDevBuild: boolean
  excludeIds: Set<string>
  receivedAt: string
}

/** `true` when a requested tag's kind-1 query failed. Notes already stored stay in place. */
async function insertKind1Notes(params: Kind1SyncParams): Promise<boolean> {
  const activeTags = productNoticeTagNames(params.isDevBuild)
  // A combined `#t` filter is OR. Announcements would fill the single 50-event
  // page and a security notice behind them would never be stored. Spellings of
  // one tag share a filter, because they name that same notice.
  const tagsToQuery = productNoticeTagsForSync({
    isDevBuild: params.isDevBuild,
    announcementsEnabled: params.announcementsEnabled,
    securityNoticesEnabled: params.securityNoticesEnabled,
  })
  let kind1FetchFailed = false
  for (const tag of tagsToQuery) {
    const events = await fetchKind1Pages({
      query: params.query,
      allowedPubkeys: params.allowedPubkeys,
      tagFilter: [...relayTagSpellings(tag)],
      excludeIds: params.excludeIds,
    })
    if (events == null) {
      kind1FetchFailed = true
      continue
    }
    await storeFetchedKind1Notes(params, activeTags, events)
  }
  return kind1FetchFailed
}

async function storeFetchedKind1Notes(
  params: Kind1SyncParams,
  activeTags: { security: string; announcement: string },
  events: Event[],
): Promise<void> {
  for (const event of events) {
    if (params.excludeIds.has(event.id)) continue
    if (event.kind !== 1) continue
    if (!params.allowedPubkeys.includes(event.pubkey)) continue
    if (!params.verifyEvent(event)) continue
    const category = classifyProductNotice(parseNostrTags(event.tags), activeTags)
    if (category == null) continue
    if (category === 'security' && !params.securityNoticesEnabled) continue
    if (category === 'announcement' && !params.announcementsEnabled) continue
    const createdAt = isoTimestampFromUnixSeconds(event.created_at)
    if (createdAt == null) continue
    await insertInboxNote(
      params.walletDb,
      {
        eventId: event.id,
        pubkey: event.pubkey,
        createdAt,
        content: stripNoteInvisibleCharacters(event.content),
        category,
        receivedAt: params.receivedAt,
        eventJson: JSON.stringify(canonicalStoredEvent(event)),
      },
      params.isDevBuild,
    )
  }
}

async function fetchKind1Pages(params: {
  query: ProductNoticeQuery
  allowedPubkeys: readonly string[]
  tagFilter: string[]
  excludeIds: Set<string>
}): Promise<Event[] | null> {
  const collected: Event[] = []
  const seenIds = new Set<string>()
  let until: number | undefined

  for (let pageIndex = 0; pageIndex < KIND1_MAX_PAGES; pageIndex += 1) {
    const filter: ProductNoticeFilter = {
      kinds: [1],
      authors: [...params.allowedPubkeys],
      '#t': params.tagFilter,
      limit: KIND1_PAGE_LIMIT,
    }
    if (until != null) filter.until = until

    const page = await params.query(filter)
    if (page.status === 'failed') return null

    let excludedOnPage = 0
    let oldestCreatedAt = Number.POSITIVE_INFINITY
    for (const event of page.events) {
      if (event.created_at < oldestCreatedAt) oldestCreatedAt = event.created_at
      if (params.excludeIds.has(event.id)) excludedOnPage += 1
      if (seenIds.has(event.id)) continue
      seenIds.add(event.id)
      collected.push(event)
    }

    // A short page has no older events behind it.
    if (page.events.length < KIND1_PAGE_LIMIT) break
    // Relays cannot drop ids in the filter. When at least half of this full page
    // was already named by a kind-5, ask for an older page so those retracted
    // ids do not crowd out notices further back. KIND1_MAX_PAGES bounds that walk.
    const mostlyExcluded = excludedOnPage * 2 >= page.events.length
    if (!mostlyExcluded) break
    // `until` is inclusive, so the next page starts one second before the oldest
    // event on this page. Stop when that cursor would not move backward.
    if (!Number.isFinite(oldestCreatedAt)) break
    const nextUntil = oldestCreatedAt - 1
    if (until != null && nextUntil >= until) break
    until = nextUntil
  }

  return collected
}

async function deleteUnverifiedInboxRows(
  walletDb: Kysely<Database>,
  isDevBuild: boolean,
  verifyEvent: (event: Event) => boolean,
): Promise<void> {
  const notes = await walletDb.selectFrom('inbox_notes').selectAll().execute()
  const invalidNoteIds = notes
    .filter((note) => !storedKind1NoteIsVerified(note, isDevBuild, verifyEvent))
    .map((note) => note.event_id)
  await deleteInboxNotesByEventId(walletDb, invalidNoteIds)

  const deletionRequests = await listInboxDeletionRequests(walletDb)
  const invalidDeletionIds = deletionRequests
    .filter((deletionRequest) => !storedKind5RequestIsVerified(deletionRequest, isDevBuild, verifyEvent))
    .map((deletionRequest) => deletionRequest.event_id)
  await deleteInboxDeletionRequestsByEventId(walletDb, invalidDeletionIds)
}
