import { Kysely, SqliteDialect } from 'kysely'
import { Migrator } from 'kysely/migration'
import Database from 'better-sqlite3'
import { afterEach, describe, expect, it } from 'vitest'
import type { Database as WalletDatabase } from '../schema'
import { completeGuide, getGuideCompletedAt, INTRODUCTION_GUIDE_ID } from '../guide-progress'
import {
  SCHEMA_MIGRATIONS_LOCK_TABLE,
  SCHEMA_MIGRATIONS_TABLE,
} from '../migrations/run-migrator'
import { walletMigrationProvider } from '../migrations/wallet-migration-provider'
import { runWalletMigrations } from '../migrations/run-wallet-migrations'
import { createTestDatabase } from '../test-helpers'

/** Last wallet migration before guide_progress exists. */
const WALLET_SCHEMA_BEFORE_GUIDE_PROGRESS = '20261125120000_rename_library_article_favorite_to_bookmark'

const FIRST_COMPLETED_AT = '2026-01-01T00:00:00.000Z'
const LATER_COMPLETED_AT = '2026-06-01T00:00:00.000Z'

function openInMemoryWalletDatabase(): Kysely<WalletDatabase> {
  return new Kysely<WalletDatabase>({
    dialect: new SqliteDialect({
      database: new Database(':memory:'),
    }),
  })
}

async function migrateWalletDatabaseTo(
  walletDb: Kysely<WalletDatabase>,
  migrationName: string,
): Promise<void> {
  const migrator = new Migrator({
    db: walletDb,
    provider: walletMigrationProvider,
    migrationTableName: SCHEMA_MIGRATIONS_TABLE,
    migrationLockTableName: SCHEMA_MIGRATIONS_LOCK_TABLE,
  })
  const { error } = await migrator.migrateTo(migrationName)
  if (error) throw error
}

describe('guide_progress', () => {
  let walletDb: Kysely<WalletDatabase>

  afterEach(async () => {
    if (walletDb) await walletDb.destroy()
  })

  it('reads a missing guide as not completed', async () => {
    walletDb = await createTestDatabase()
    await expect(getGuideCompletedAt(walletDb, INTRODUCTION_GUIDE_ID)).resolves.toBeNull()
  })

  it('keeps the original completed_at when completion is recorded twice', async () => {
    walletDb = await createTestDatabase()
    await completeGuide(walletDb, INTRODUCTION_GUIDE_ID, FIRST_COMPLETED_AT)
    await completeGuide(walletDb, INTRODUCTION_GUIDE_ID, LATER_COMPLETED_AT)
    await expect(getGuideCompletedAt(walletDb, INTRODUCTION_GUIDE_ID)).resolves.toBe(
      FIRST_COMPLETED_AT,
    )
  })

  it('leaves guide_progress empty on a new database', async () => {
    walletDb = await createTestDatabase()
    const rows = await walletDb.selectFrom('guide_progress').selectAll().execute()
    expect(rows).toEqual([])
  })

  it('stamps introduction when the database already has user data', async () => {
    walletDb = openInMemoryWalletDatabase()
    await migrateWalletDatabaseTo(walletDb, WALLET_SCHEMA_BEFORE_GUIDE_PROGRESS)
    await walletDb
      .insertInto('settings')
      .values({ key: 'app_last_opened_at', value: FIRST_COMPLETED_AT })
      .execute()

    await runWalletMigrations(walletDb)

    const completedAt = await getGuideCompletedAt(walletDb, INTRODUCTION_GUIDE_ID)
    expect(completedAt).toEqual(expect.any(String))
    expect(Number.isNaN(Date.parse(completedAt ?? ''))).toBe(false)
  })
})
