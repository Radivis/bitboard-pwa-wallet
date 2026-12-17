/**
 * Lab backup ZIP layout. Unsigned single SQLite inside DEFLATE ZIP (same as export).
 * Must match [`DataBackupsCard`](frontend/src/components/settings/DataBackupsCard.tsx) export naming.
 */
export const LAB_BACKUP_SQLITE_ENTRY_NAME = 'bitcoin-codex-lab-backup.sqlite'

export const LAB_BACKUP_ZIP_FILENAME = 'bitcoin-codex-lab-backup.zip'

/** ZIP entry name written before the Bitcoin Codex rename. Import still accepts it. */
export const LEGACY_LAB_BACKUP_SQLITE_ENTRY_NAME = 'bitboard-lab-backup.sqlite'
