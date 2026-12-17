import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react'
import { toast } from 'sonner'
import { LAB_SQLITE_OPFS_BASENAME } from '@/db/opfs/opfs-sqlite-database-names'
import { destroyLabDatabase, ensureLabMigrated } from '@/db/lab-database'
import { BackupZipInvalidError } from '@/lib/shared/backup-zip-invalid-error'
import {
  opfsRootFileExists,
  readBlobFromOpfsRootIfExists,
  triggerBrowserSaveLocalBlob,
} from '@/db/opfs/opfs-root-file'
import { replaceOpfsSqliteAfterDestroy } from '@/db/opfs/opfs-sqlite-replace-and-reload'
import { LAB_BACKUP_SQLITE_ENTRY_NAME, LAB_BACKUP_ZIP_FILENAME } from '@/lib/lab/lab-backup-constants'
import { parseLabBackupZipFile } from '@/lib/lab/lab-backup-import'
import { zipSingleFileForLocalExport } from '@/lib/settings/zip-single-file-export'

export function useLabDataBackup() {
  const [labFileExists, setLabFileExists] = useState<boolean | null>(null)
  const [labExportBusy, setLabExportBusy] = useState(false)
  const [labImportWipeOpen, setLabImportWipeOpen] = useState(false)
  const [labImportBusy, setLabImportBusy] = useState(false)
  const [pendingLabSqlite, setPendingLabSqlite] = useState<Uint8Array | null>(null)
  const labImportFileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const labFileIsPresent = await opfsRootFileExists(LAB_SQLITE_OPFS_BASENAME)
        if (!cancelled) setLabFileExists(labFileIsPresent)
      } catch {
        if (!cancelled) setLabFileExists(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const exportLab = useCallback(async () => {
    setLabExportBusy(true)
    try {
      const blob = await readBlobFromOpfsRootIfExists(LAB_SQLITE_OPFS_BASENAME)
      if (!blob) {
        toast.error('Lab data file was not found. Open the Lab at least once to create it.')
        return
      }
      const zipped = await zipSingleFileForLocalExport(blob, LAB_BACKUP_SQLITE_ENTRY_NAME)
      triggerBrowserSaveLocalBlob(zipped, LAB_BACKUP_ZIP_FILENAME)
      toast.success('Lab data exported as a ZIP on this device.')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Export failed.')
    } finally {
      setLabExportBusy(false)
    }
  }, [])

  const onLabImportFilePick = useCallback(async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!file.name.toLowerCase().endsWith('.zip')) {
      toast.error('Please choose a ZIP file.')
      return
    }
    try {
      const { sqliteBytes } = await parseLabBackupZipFile(file)
      setPendingLabSqlite(sqliteBytes)
      setLabImportWipeOpen(true)
    } catch (error) {
      if (error instanceof BackupZipInvalidError) {
        toast.error(error.message)
      } else {
        toast.error(error instanceof Error ? error.message : 'Could not read lab backup ZIP.')
      }
    }
  }, [])

  const cancelLabImportFlow = useCallback(() => {
    setPendingLabSqlite(null)
    setLabImportWipeOpen(false)
  }, [])

  const runLabImportAfterWipeConfirm = useCallback(async () => {
    if (!pendingLabSqlite) return
    const sqliteBytes = pendingLabSqlite
    setPendingLabSqlite(null)
    setLabImportWipeOpen(false)
    setLabImportBusy(true)
    try {
      await replaceOpfsSqliteAfterDestroy({
        opfsBasename: LAB_SQLITE_OPFS_BASENAME,
        sqliteBytes,
        destroyDatabase: destroyLabDatabase,
        ensureMigrated: ensureLabMigrated,
        successToastMessage: 'Lab backup imported. Reloading…',
        onBeforeReload: () => setLabFileExists(true),
      })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Lab import failed.')
    } finally {
      setLabImportBusy(false)
    }
  }, [pendingLabSqlite])

  return {
    labFileExists,
    labExportBusy,
    labImportBusy,
    labImportWipeOpen,
    labImportFileInputRef,
    exportLab,
    onLabImportFilePick,
    cancelLabImportFlow,
    runLabImportAfterWipeConfirm,
  }
}
