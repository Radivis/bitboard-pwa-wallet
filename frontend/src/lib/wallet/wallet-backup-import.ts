import JSZip from 'jszip'
import { WalletBackupZipInvalidError } from '@/lib/shared/backup-zip-invalid-error'
import { readFileAsArrayBuffer } from '@/lib/shared/read-file-as-array-buffer'
import {
  LEGACY_WALLET_BACKUP_MANIFEST_ENTRY_NAME,
  LEGACY_WALLET_BACKUP_SQLITE_ENTRY_NAME,
  WALLET_BACKUP_MANIFEST_ENTRY_NAME,
  WALLET_BACKUP_SQLITE_ENTRY_NAME,
} from '@/lib/wallet/wallet-backup-constants'

export async function parseWalletBackupZipFile(file: File): Promise<{
  sqliteBytes: Uint8Array
  manifestJson: string
}> {
  const zipBytes = await readFileAsArrayBuffer(file)
  const zip = await JSZip.loadAsync(zipBytes)
  const sqliteEntry =
    zip.file(WALLET_BACKUP_SQLITE_ENTRY_NAME) ?? zip.file(LEGACY_WALLET_BACKUP_SQLITE_ENTRY_NAME)
  const manifestEntry =
    zip.file(WALLET_BACKUP_MANIFEST_ENTRY_NAME) ??
    zip.file(LEGACY_WALLET_BACKUP_MANIFEST_ENTRY_NAME)
  if (!sqliteEntry || !manifestEntry) {
    throw new WalletBackupZipInvalidError(
      'This ZIP is not a signed Bitcoin Codex wallet backup (expected wallet SQLite file and manifest).',
    )
  }
  const sqliteBuf = await sqliteEntry.async('arraybuffer')
  const manifestJson = await manifestEntry.async('string')
  return { sqliteBytes: new Uint8Array(sqliteBuf), manifestJson }
}

export { WalletBackupZipInvalidError }
