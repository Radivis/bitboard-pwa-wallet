import type { Kysely } from 'kysely'
import type { Database } from '@/db/schema'
import type { ProductNoticeCategory } from '@/lib/inbox/classify-product-notice'
import { isAllowedAnnouncementPubkey } from '@/lib/inbox/product-notice-constants'

/**
 * Event ids per `IN (...)` update. SQLite’s default host-parameter limit is
 * 32766 (`SQLITE_MAX_VARIABLE_NUMBER`); this batch stays under that.
 * https://www.sqlite.org/limits.html#max_variable_number
 */
const SQLITE_PARAMETER_CHUNK = 256

/**
 * Inserts store only a pubkey from the compiled allowlist. When a later release
 * drops a key from that list, this deletes the notes and kind-5 rows it left behind.
 */
export async function deleteInboxRowsFromRetiredAuthors(
  walletDb: Kysely<Database>,
  allowedPubkeys: readonly string[],
): Promise<void> {
  if (allowedPubkeys.length === 0) return
  const stillAllowed = [...allowedPubkeys]
  await walletDb.deleteFrom('inbox_notes').where('pubkey', 'not in', stillAllowed).execute()
  await walletDb
    .deleteFrom('inbox_deletion_requests')
    .where('pubkey', 'not in', stillAllowed)
    .execute()
}

export async function listInboxDeletionRequests(walletDb: Kysely<Database>) {
  return walletDb.selectFrom('inbox_deletion_requests').selectAll().execute()
}

export async function insertInboxDeletionRequest(
  walletDb: Kysely<Database>,
  row: { eventId: string; pubkey: string; eventJson: string; receivedAt: string },
): Promise<void> {
  await walletDb
    .insertInto('inbox_deletion_requests')
    .values({
      event_id: row.eventId,
      pubkey: row.pubkey,
      event_json: row.eventJson,
      received_at: row.receivedAt,
    })
    .onConflict((conflict) => conflict.column('event_id').doNothing())
    .execute()
}

export async function deleteInboxNotesByEventId(
  walletDb: Kysely<Database>,
  eventIds: string[],
): Promise<void> {
  for (const eventIdChunk of chunk(eventIds, SQLITE_PARAMETER_CHUNK)) {
    if (eventIdChunk.length === 0) continue
    await walletDb.deleteFrom('inbox_notes').where('event_id', 'in', eventIdChunk).execute()
  }
}

export async function deleteInboxDeletionRequestsByEventId(
  walletDb: Kysely<Database>,
  eventIds: string[],
): Promise<void> {
  for (const eventIdChunk of chunk(eventIds, SQLITE_PARAMETER_CHUNK)) {
    if (eventIdChunk.length === 0) continue
    await walletDb
      .deleteFrom('inbox_deletion_requests')
      .where('event_id', 'in', eventIdChunk)
      .execute()
  }
}

export async function flagInboxNotesRetracted(
  walletDb: Kysely<Database>,
  eventIds: string[],
): Promise<void> {
  for (const eventIdChunk of chunk(eventIds, SQLITE_PARAMETER_CHUNK)) {
    if (eventIdChunk.length === 0) continue
    await walletDb
      .updateTable('inbox_notes')
      .set({ retracted: 1 })
      .where('event_id', 'in', eventIdChunk)
      .execute()
  }
}

/** Stores a note only when `pubkey` is on the allowlist for this build. */
export async function insertInboxNote(
  walletDb: Kysely<Database>,
  row: {
    eventId: string
    pubkey: string
    createdAt: string
    content: string
    category: ProductNoticeCategory
    receivedAt: string
    eventJson: string
  },
  isDevBuild: boolean,
): Promise<void> {
  if (!isAllowedAnnouncementPubkey(row.pubkey, isDevBuild)) return
  await walletDb
    .insertInto('inbox_notes')
    .values({
      event_id: row.eventId,
      pubkey: row.pubkey,
      created_at: row.createdAt,
      content: row.content,
      category: row.category,
      retracted: 0,
      received_at: row.receivedAt,
      read_at: null,
      event_json: row.eventJson,
    })
    .onConflict((conflict) => conflict.column('event_id').doNothing())
    .execute()
}

export async function countUnreadInboxNotes(
  walletDb: Kysely<Database>,
  categories: ProductNoticeCategory[],
): Promise<number> {
  if (categories.length === 0) return 0
  const countRow = await walletDb
    .selectFrom('inbox_notes')
    .select((expressionBuilder) => expressionBuilder.fn.countAll<number>().as('unread_count'))
    .where('category', 'in', categories)
    .where('retracted', '=', 0)
    .where('read_at', 'is', null)
    .executeTakeFirst()
  return Number(countRow?.unread_count ?? 0)
}

export async function listInboxNotes(
  walletDb: Kysely<Database>,
  categories: ProductNoticeCategory[],
) {
  if (categories.length === 0) return []
  return walletDb
    .selectFrom('inbox_notes')
    .selectAll()
    .where('category', 'in', categories)
    .where('retracted', '=', 0)
    .orderBy('created_at', 'desc')
    .orderBy('event_id', 'desc')
    .execute()
}

/**
 * Stores `readAt` only while the note is still unread, so a later Read click
 * keeps the first timestamp. `null` marks the note unread again.
 */
export async function setInboxNoteReadAt(
  walletDb: Kysely<Database>,
  eventId: string,
  readAt: string | null,
): Promise<void> {
  if (readAt == null) {
    await walletDb
      .updateTable('inbox_notes')
      .set({ read_at: null })
      .where('event_id', '=', eventId)
      .execute()
    return
  }
  await markInboxNotesRead(walletDb, [eventId], readAt)
}

export async function markInboxNotesRead(
  walletDb: Kysely<Database>,
  eventIds: string[],
  readAt: string,
): Promise<void> {
  for (const eventIdChunk of chunk(eventIds, SQLITE_PARAMETER_CHUNK)) {
    if (eventIdChunk.length === 0) continue
    await walletDb
      .updateTable('inbox_notes')
      .set({ read_at: readAt })
      .where('event_id', 'in', eventIdChunk)
      .where('read_at', 'is', null)
      .execute()
  }
}

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = []
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size))
  }
  return chunks
}
