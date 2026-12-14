import type { Kysely } from 'kysely'

/**
 * Stores the signed kind-1 event beside the inbox row so a later sync can
 * check the signature. Null for rows written before this column existed.
 * No `down`: rolling back wallet DDL is unsafe; use a new forward migration instead.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- migrations run over multiple DB shapes
export async function up(db: Kysely<any>): Promise<void> {
  await db.schema.alterTable('inbox_notes').addColumn('event_json', 'text').execute()
}
