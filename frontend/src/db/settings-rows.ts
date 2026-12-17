import type { Kysely } from 'kysely'
import type { Database } from '@/db/schema'

/** Kysely handle or the transaction passed to `transaction().execute`. */
type SettingsDatabase = Kysely<Database>

export async function readSetting(
  walletDb: SettingsDatabase,
  key: string,
): Promise<string | null> {
  const settingsRow = await walletDb
    .selectFrom('settings')
    .select('value')
    .where('key', '=', key)
    .executeTakeFirst()
  return settingsRow?.value ?? null
}

export async function writeSetting(
  walletDb: SettingsDatabase,
  key: string,
  value: string,
): Promise<void> {
  await walletDb
    .insertInto('settings')
    .values({ key, value })
    .onConflict((conflict) => conflict.column('key').doUpdateSet({ value }))
    .execute()
}

export async function deleteSetting(walletDb: SettingsDatabase, key: string): Promise<void> {
  await walletDb.deleteFrom('settings').where('key', '=', key).execute()
}
