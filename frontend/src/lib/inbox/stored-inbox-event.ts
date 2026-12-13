import type { Event } from 'nostr-tools'
import { classifyProductNotice } from '@/lib/inbox/classify-product-notice'
import { nostrTagsFromUnknown, parseNostrTags, type NostrTag } from '@/lib/inbox/nostr-tag'
import {
  isAllowedAnnouncementPubkey,
  productNoticeTagNames,
} from '@/lib/inbox/product-notice-constants'
import { stripNoteInvisibleCharacters } from '@/lib/inbox/strip-note-invisible-characters'

/** `null` when `created_at` is outside the range `Date` can store. */
export function isoTimestampFromUnixSeconds(unixSeconds: number): string | null {
  if (!Number.isFinite(unixSeconds)) return null
  const millis = unixSeconds * 1000
  if (!Number.isFinite(millis)) return null
  const createdAt = new Date(millis)
  if (Number.isNaN(createdAt.getTime())) return null
  return createdAt.toISOString()
}

type StoredNostrEvent = {
  id: string
  pubkey: string
  created_at: number
  kind: number
  tags: NostrTag[]
  content: string
  sig: string
}

export function canonicalStoredEvent(event: Event): StoredNostrEvent {
  return {
    id: event.id,
    pubkey: event.pubkey,
    // Nostr event JSON uses this field name.
    // eslint-disable-next-line @typescript-eslint/naming-convention -- protocol field
    created_at: event.created_at,
    kind: event.kind,
    tags: nostrTagsFromUnknown(event.tags) ?? parseNostrTags(event.tags),
    content: event.content,
    sig: event.sig,
  }
}

type StoredEventIdentity = {
  event_id: string
  pubkey: string
}

/** A kind-1 row whose displayed fields are the signed event, and whose signature checks out. */
export function storedKind1NoteIsVerified(
  row: StoredEventIdentity & {
    created_at: string
    content: string
    category: string
    event_json: string | null
  },
  isDevBuild: boolean,
  verifyEvent: (event: Event) => boolean,
): boolean {
  const event = parseStoredNostrEvent(row.event_json)
  if (event == null) return false
  if (!signedEventMatchesRow(event, row, 1, isDevBuild, verifyEvent)) return false
  const createdAt = isoTimestampFromUnixSeconds(event.created_at)
  if (createdAt == null || createdAt !== row.created_at) return false
  if (stripNoteInvisibleCharacters(event.content) !== row.content) return false
  const category = classifyProductNotice(event.tags, productNoticeTagNames(isDevBuild))
  return category != null && category === row.category
}

/** A kind-5 row whose stored JSON is the signed deletion request. */
export function storedKind5RequestIsVerified(
  row: StoredEventIdentity & { event_json: string },
  isDevBuild: boolean,
  verifyEvent: (event: Event) => boolean,
): boolean {
  const event = parseStoredNostrEvent(row.event_json)
  if (event == null) return false
  return signedEventMatchesRow(event, row, 5, isDevBuild, verifyEvent)
}

function signedEventMatchesRow(
  event: StoredNostrEvent,
  row: StoredEventIdentity,
  expectedKind: number,
  isDevBuild: boolean,
  verifyEvent: (event: Event) => boolean,
): boolean {
  if (event.id !== row.event_id) return false
  if (event.pubkey !== row.pubkey) return false
  if (event.kind !== expectedKind) return false
  if (!isAllowedAnnouncementPubkey(event.pubkey, isDevBuild)) return false
  return verifyEvent(nostrToolsEvent(event))
}

function nostrToolsEvent(event: StoredNostrEvent): Event {
  return {
    id: event.id,
    pubkey: event.pubkey,
    // Nostr event JSON uses this field name.
    // eslint-disable-next-line @typescript-eslint/naming-convention -- protocol field
    created_at: event.created_at,
    kind: event.kind,
    tags: event.tags.map((tag) => [...tag]),
    content: event.content,
    sig: event.sig,
  }
}

function parseStoredNostrEvent(eventJson: string | null): StoredNostrEvent | null {
  if (eventJson == null) return null
  try {
    const parsed: unknown = JSON.parse(eventJson)
    if (parsed == null || typeof parsed !== 'object') return null
    const record = parsed as Record<string, unknown>
    const createdAt = record.created_at
    if (typeof record.id !== 'string') return null
    if (typeof record.pubkey !== 'string') return null
    if (typeof createdAt !== 'number') return null
    if (typeof record.kind !== 'number') return null
    if (typeof record.content !== 'string') return null
    if (typeof record.sig !== 'string') return null
    const tags = nostrTagsFromUnknown(record.tags)
    if (tags == null) return null
    return {
      id: record.id,
      pubkey: record.pubkey,
      // Nostr event JSON uses this field name.
      // eslint-disable-next-line @typescript-eslint/naming-convention -- protocol field
      created_at: createdAt,
      kind: record.kind,
      tags,
      content: record.content,
      sig: record.sig,
    }
  } catch {
    return null
  }
}
