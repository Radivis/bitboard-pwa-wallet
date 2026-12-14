import type { ColumnType, Generated, Insertable, Selectable, Updateable } from 'kysely'

export const SQLITE_FALSE = 0
export const SQLITE_TRUE = 1

export interface Database {
  wallets: WalletsTable
  settings: SettingsTable
  wallet_secrets: WalletSecretsTable
  library_history: LibraryHistoryTable
  library_articles: LibraryArticlesTable
  guide_progress: GuideProgressTable
  device_data_migrations: DeviceDataMigrationsTable
  wallet_data_migrations: WalletDataMigrationsTable
  inbox_notes: InboxNotesTable
  inbox_deletion_requests: InboxDeletionRequestsTable
}

interface WalletsTable {
  wallet_id: Generated<number>
  name: string
  created_at: string
  /** SQLite BOOLEAN; JS `boolean` when selected, bind `0`/`1` on insert/update (driver limitation). Omit on insert to use DB default `false`. */
  no_mnemonic_backup: ColumnType<boolean, number | undefined, number>
}

export type Wallet = Selectable<WalletsTable>
export type NewWallet = Insertable<WalletsTable>
export type WalletUpdate = Updateable<WalletsTable>

interface SettingsTable {
  key: string
  value: string
}

export type Setting = Selectable<SettingsTable>

interface WalletSecretsTable {
  wallet_secrets_id: Generated<number>
  wallet_id: number
  /** Monotonic row version for optimistic-concurrency writes. */
  revision: number
  /** Payload ciphertext: JSON of WalletSecretsPayload only. */
  encrypted_data: Uint8Array
  iv: Uint8Array
  salt: Uint8Array
  /** Argon2id PHC parameter prefix; salt stored separately. */
  kdf_phc: string
  /** Separate mnemonic ciphertext (split storage layout). */
  mnemonic_encrypted_data: Uint8Array
  mnemonic_iv: Uint8Array
  mnemonic_salt: Uint8Array
  mnemonic_kdf_phc: string
  created_at: string
  updated_at: string
}

export type WalletSecret = Selectable<WalletSecretsTable>
export type NewWalletSecret = Insertable<WalletSecretsTable>
export type WalletSecretUpdate = Updateable<WalletSecretsTable>

interface LibraryHistoryTable {
  library_history_id: Generated<number>
  accessed_at: string
  access_path: string
}

export type LibraryHistoryRow = Selectable<LibraryHistoryTable>
export type NewLibraryHistoryRow = Insertable<LibraryHistoryTable>

interface LibraryArticlesTable {
  article_slug: string
  /** SQLite BOOLEAN; JS `boolean` when selected, bind `0`/`1` on insert/update (driver limitation). */
  is_bookmarked: ColumnType<boolean, number, number>
}

export type LibraryArticleRow = Selectable<LibraryArticlesTable>
export type NewLibraryArticleRow = Insertable<LibraryArticlesTable>
export type LibraryArticleUpdate = Updateable<LibraryArticlesTable>

/** One row per guide the user has finished. Absence means not completed. */
interface GuideProgressTable {
  guide_id: string
  completed_at: string
}

/** One row per device-level data migration (e.g. settings rewrites). */
interface DeviceDataMigrationsTable {
  migration_name: string
  applied_at: string
  /** Plaintext outcome derived from plaintext device settings only. */
  result: string | null
}

export type DeviceDataMigrationRow = Selectable<DeviceDataMigrationsTable>

/**
 * One marker per (wallet, data migration). Plaintext, so no result column:
 * every wallet gets every marker regardless of what the migration changed.
 */
interface WalletDataMigrationsTable {
  wallet_id: number
  migration_name: string
  applied_at: string
}

export type WalletDataMigrationRow = Selectable<WalletDataMigrationsTable>

interface InboxNotesTable {
  event_id: string
  pubkey: string
  /** ISO-8601 timestamp from the Nostr event `created_at`. */
  created_at: string
  content: string
  /** `security` or `announcement`. */
  category: string
  /**
   * SQLite 0/1. `1` means a stored kind-5 named this event id.
   * Several kind-5 events can name the same note, so this stays a flag instead of one kind-5 id.
   */
  retracted: number
  received_at: string
  read_at: string | null
  /**
   * Canonical kind-1 event JSON. Null on rows written before the column existed.
   * Sync drops a row whose event is missing or fails verification.
   */
  event_json: string | null
}

export type InboxNoteRow = Selectable<InboxNotesTable>

interface InboxDeletionRequestsTable {
  event_id: string
  pubkey: string
  /** Canonical verified kind-5 event JSON. */
  event_json: string
  received_at: string
}

export type InboxDeletionRequestRow = Selectable<InboxDeletionRequestsTable>
