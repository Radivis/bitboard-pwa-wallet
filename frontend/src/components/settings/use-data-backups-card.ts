import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { WALLET_MIGRATION_FAILURE_OPFS_FILENAME } from '@/db/migrations/wallet-migration-failure-report'
import {
  opfsRootFileExists,
  readTextFileFromOpfsRootIfExists,
  triggerBrowserSaveLocalBlob,
} from '@/db/opfs/opfs-root-file'
import { zipSingleFileForLocalExport } from '@/lib/settings/zip-single-file-export'
import { useLabDataBackup } from '@/components/lab/use-lab-data-backup'
import { useNearZeroSecurityStore } from '@/stores/nearZeroSecurityStore'
import { useWalletBackupExport } from '@/components/settings/use-wallet-backup-export'
import { useWalletBackupImport } from '@/components/settings/use-wallet-backup-import'

const MIGRATION_REPORT_INNER_NAME = 'wallet-schema-migration-failure.json'
const MIGRATION_REPORT_ZIP_NAME = 'wallet-schema-migration-failure.zip'

export function useDataBackupsCard() {
  const nearZeroActive = useNearZeroSecurityStore((nearZeroSecurityState) => nearZeroSecurityState.active)
  const walletBackupExport = useWalletBackupExport()
  const walletBackupImport = useWalletBackupImport()
  const labDataBackup = useLabDataBackup()

  const [migrationReportExists, setMigrationReportExists] = useState(false)
  const [reportExportBusy, setReportExportBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const reportExists = await opfsRootFileExists(WALLET_MIGRATION_FAILURE_OPFS_FILENAME)
        if (!cancelled) setMigrationReportExists(reportExists)
      } catch {
        if (!cancelled) setMigrationReportExists(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const exportBusy = walletBackupExport.walletExportBusy
    ? 'wallet'
    : labDataBackup.labExportBusy
      ? 'lab'
      : reportExportBusy
        ? 'report'
        : null

  const exportMigrationReport = useCallback(async () => {
    setReportExportBusy(true)
    try {
      const text = await readTextFileFromOpfsRootIfExists(WALLET_MIGRATION_FAILURE_OPFS_FILENAME)
      if (!text) {
        toast.error('Migration error report was not found.')
        setMigrationReportExists(false)
        return
      }
      const jsonBlob = new Blob([text], { type: 'application/json' })
      const zipped = await zipSingleFileForLocalExport(jsonBlob, MIGRATION_REPORT_INNER_NAME)
      triggerBrowserSaveLocalBlob(zipped, MIGRATION_REPORT_ZIP_NAME)
      toast.success('Error report exported as a ZIP on this device.')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Export failed.')
    } finally {
      setReportExportBusy(false)
    }
  }, [])

  const anyImportBusy = walletBackupImport.importBusy || labDataBackup.labImportBusy

  return {
    nearZeroActive,
    migrationReportExists,
    labDataBackup,
    exportBusy,
    exportPasswordOpen: walletBackupExport.exportPasswordOpen,
    setExportPasswordOpen: walletBackupExport.setExportPasswordOpen,
    importWipeOpen: walletBackupImport.importWipeOpen,
    importPasswordOpen: walletBackupImport.importPasswordOpen,
    setImportPasswordOpen: walletBackupImport.setImportPasswordOpen,
    importBusy: walletBackupImport.importBusy,
    importFileInputRef: walletBackupImport.importFileInputRef,
    runSignedWalletExport: walletBackupExport.runSignedWalletExport,
    exportWallet: walletBackupExport.exportWallet,
    exportMigrationReport,
    onImportFilePick: walletBackupImport.onImportFilePick,
    cancelImportFlow: walletBackupImport.cancelImportFlow,
    confirmWipeImport: walletBackupImport.confirmWipeImport,
    runVerifiedImport: walletBackupImport.runVerifiedImport,
    runUnverifiedWalletBackupImport: walletBackupImport.runUnverifiedWalletBackupImport,
    abortWalletBackupImportBypass: walletBackupImport.abortWalletBackupImportBypass,
    checkSigningPasswordMatchesAppPassword: walletBackupExport.checkSigningPasswordMatchesAppPassword,
    importBypassModalOpen: walletBackupImport.importBypassModalOpen,
    importVerifyInlineMessage: walletBackupImport.importVerifyInlineMessage,
    importPasswordResetKey: walletBackupImport.importPasswordResetKey,
    anyImportBusy,
  }
}
