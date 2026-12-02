import type { Kysely } from 'kysely'

/**
 * Per-guide completion. No `down`: rolling back wallet DDL is unsafe; use new
 * forward migrations instead.
 *
 * Existing databases are stamped so an upgrade does not send people who already
 * use the app through the introduction. A first launch has no rows in the
 * activity tables yet, because those writes happen after migrations.
 */

/** Frozen copy of `INTRODUCTION_GUIDE_ID`. A rename needs a new forward migration. */
const INTRODUCTION_GUIDE_ID = 'introduction'

const USER_ACTIVITY_TABLES = ['wallets', 'settings', 'library_history', 'library_articles'] as const

async function tableHasAnyRow(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- migrations run over multiple DB shapes
  db: Kysely<any>,
  tableName: (typeof USER_ACTIVITY_TABLES)[number],
): Promise<boolean> {
  const activityRow = await db
    .selectFrom(tableName)
    .select((expressionBuilder) => expressionBuilder.lit(1).as('row_present'))
    .limit(1)
    .executeTakeFirst()
  return activityRow != null
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- migrations run over multiple DB shapes
async function databaseHasUserActivity(db: Kysely<any>): Promise<boolean> {
  for (const tableName of USER_ACTIVITY_TABLES) {
    if (await tableHasAnyRow(db, tableName)) return true
  }
  return false
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- migrations run over multiple DB shapes
export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable('guide_progress')
    .ifNotExists()
    .addColumn('guide_id', 'text', (col) => col.primaryKey())
    .addColumn('completed_at', 'text', (col) => col.notNull())
    .execute()

  if (!(await databaseHasUserActivity(db))) return

  await db
    .insertInto('guide_progress')
    .values({
      guide_id: INTRODUCTION_GUIDE_ID,
      completed_at: new Date().toISOString(),
    })
    .execute()
}
