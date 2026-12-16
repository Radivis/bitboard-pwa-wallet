import type { Kysely } from 'kysely'

/**
 * Product-notice inbox and kind-5 deletion requests.
 * `created_at`, `received_at`, and `read_at` are ISO-8601 timestamps.
 * No `down`: rolling back wallet DDL is unsafe; use a new forward migration instead.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- migrations run over multiple DB shapes
export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable('inbox_notes')
    .ifNotExists()
    .addColumn('event_id', 'text', (col) => col.primaryKey())
    .addColumn('pubkey', 'text', (col) => col.notNull())
    .addColumn('created_at', 'text', (col) => col.notNull())
    .addColumn('content', 'text', (col) => col.notNull())
    .addColumn('category', 'text', (col) => col.notNull())
    .addColumn('retracted', 'integer', (col) => col.notNull().defaultTo(0))
    .addColumn('received_at', 'text', (col) => col.notNull())
    .addColumn('read_at', 'text')
    .execute()

  await db.schema
    .createTable('inbox_deletion_requests')
    .ifNotExists()
    .addColumn('event_id', 'text', (col) => col.primaryKey())
    .addColumn('pubkey', 'text', (col) => col.notNull())
    .addColumn('event_json', 'text', (col) => col.notNull())
    .addColumn('received_at', 'text', (col) => col.notNull())
    .execute()
}
