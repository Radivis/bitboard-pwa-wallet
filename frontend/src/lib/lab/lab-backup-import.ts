import JSZip from 'jszip'
import { LabBackupZipInvalidError } from '@/lib/shared/backup-zip-invalid-error'
import {
  LAB_BACKUP_SQLITE_ENTRY_NAME,
  LEGACY_LAB_BACKUP_SQLITE_ENTRY_NAME,
} from '@/lib/lab/lab-backup-constants'
import { readFileAsArrayBuffer } from '@/lib/shared/read-file-as-array-buffer'

/**
 * Reads an unsigned lab backup ZIP (single `bitcoin-codex-lab-backup.sqlite` entry).
 * Also accepts the previous entry name `bitboard-lab-backup.sqlite`.
 */
export async function parseLabBackupZipFile(file: File): Promise<{ sqliteBytes: Uint8Array }> {
  const zipBytes = await readFileAsArrayBuffer(file)
  const zip = await JSZip.loadAsync(zipBytes)
  const sqliteEntry =
    zip.file(LAB_BACKUP_SQLITE_ENTRY_NAME) ?? zip.file(LEGACY_LAB_BACKUP_SQLITE_ENTRY_NAME)
  if (!sqliteEntry) {
    throw new LabBackupZipInvalidError(
      'This ZIP is not a Bitcoin Codex lab backup (expected bitcoin-codex-lab-backup.sqlite inside the archive).',
    )
  }
  const sqliteBuf = await sqliteEntry.async('arraybuffer')
  return { sqliteBytes: new Uint8Array(sqliteBuf) }
}

export { LabBackupZipInvalidError }
