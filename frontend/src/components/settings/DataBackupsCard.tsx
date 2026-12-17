import { Database, FileWarning, Upload } from 'lucide-react'
import { DesignButton } from '@/components/design/DesignButton'
import { sectionGapClassName } from '@/components/design/section-gap'
import {
  DesignCard,
  DesignCardContent,
  DesignCardDescription,
  DesignCardHeader,
  DesignCardTitle,
} from '@/components/design/DesignCard'
import { ConfirmationDialog } from '@/components/ConfirmationDialog'
import { LabBackupControls } from '@/components/lab/LabBackupControls'
import { WalletBackupExportPasswordModal } from '@/components/settings/WalletBackupExportPasswordModal'
import { WalletBackupImportBypassModal } from '@/components/settings/WalletBackupImportBypassModal'
import { WalletBackupImportPasswordModal } from '@/components/settings/WalletBackupImportPasswordModal'
import { useDataBackupsCard } from '@/components/settings/use-data-backups-card'

export const WALLET_EXPORT_REQUIRES_APP_PASSWORD_NOTE =
  'Wallet exports require an app password.'

export const WALLET_EXPORT_REQUIRES_APP_PASSWORD_NOTE_ID =
  'wallet-export-requires-app-password-note'

export function DataBackupsCard() {
  const {
    nearZeroActive,
    migrationReportExists,
    labDataBackup,
    exportBusy,
    exportPasswordOpen,
    setExportPasswordOpen,
    importWipeOpen,
    importPasswordOpen,
    setImportPasswordOpen,
    importBusy,
    importFileInputRef,
    runSignedWalletExport,
    exportWallet,
    exportMigrationReport,
    onImportFilePick,
    cancelImportFlow,
    confirmWipeImport,
    runVerifiedImport,
    runUnverifiedWalletBackupImport,
    abortWalletBackupImportBypass,
    checkSigningPasswordMatchesAppPassword,
    importBypassModalOpen,
    importVerifyInlineMessage,
    importPasswordResetKey,
    anyImportBusy,
  } = useDataBackupsCard()

  return (
    <DesignCard id="data-backups">
      <input
        ref={importFileInputRef}
        type="file"
        accept=".zip,application/zip"
        className="hidden"
        aria-hidden
        onChange={(e) => void onImportFilePick(e)}
      />
      <WalletBackupExportPasswordModal
        open={exportPasswordOpen}
        onOpenChange={setExportPasswordOpen}
        onCancel={() => setExportPasswordOpen(false)}
        onConfirm={runSignedWalletExport}
        isBusy={exportBusy === 'wallet'}
        checkSigningPasswordMatchesAppPassword={checkSigningPasswordMatchesAppPassword}
      />
      <ConfirmationDialog
        open={importWipeOpen}
        title="Replace local wallet data?"
        message="This will permanently delete the wallet database stored on this device and replace it with the backup from the ZIP. Other tabs may still hold old state until you reload. This cannot be undone."
        confirmText="Continue"
        cancelText="Cancel"
        variant="destructive"
        onConfirm={confirmWipeImport}
        onCancel={cancelImportFlow}
      />
      <WalletBackupImportBypassModal
        open={importBypassModalOpen}
        onOpenChange={(open) => {
          if (!open) abortWalletBackupImportBypass()
        }}
        onAbort={abortWalletBackupImportBypass}
        onProceedAnyway={runUnverifiedWalletBackupImport}
        isBusy={importBusy}
      />
      <WalletBackupImportPasswordModal
        open={importPasswordOpen}
        onOpenChange={setImportPasswordOpen}
        onCancel={cancelImportFlow}
        onConfirm={runVerifiedImport}
        isBusy={importBusy}
        verificationError={importVerifyInlineMessage}
        passwordResetKey={importPasswordResetKey}
      />
      <DesignCardHeader>
        <DesignCardTitle>Data Backups</DesignCardTitle>
        <DesignCardDescription>
          Export full local database files from this device as ZIP archives. Wallet exports are
          signed with a password you choose. Lab exports are a single SQLite file in a ZIP
          with no cryptographic signature.
        </DesignCardDescription>
      </DesignCardHeader>
      <DesignCardContent className={sectionGapClassName}>
        <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <DesignButton
            type="button"
            appearance="primary"
            disabled={nearZeroActive || exportBusy !== null}
            onClick={() => exportWallet()}
            className="w-full sm:w-auto"
            aria-describedby={
              nearZeroActive ? WALLET_EXPORT_REQUIRES_APP_PASSWORD_NOTE_ID : undefined
            }
          >
            <Database className="size-4" aria-hidden />
            Export wallet data
          </DesignButton>
          {nearZeroActive ? (
            <DesignCardDescription
              id={WALLET_EXPORT_REQUIRES_APP_PASSWORD_NOTE_ID}
              className="sm:max-w-md"
            >
              {WALLET_EXPORT_REQUIRES_APP_PASSWORD_NOTE}
            </DesignCardDescription>
          ) : null}
          <DesignButton
            type="button"
            appearance="secondary"
            disabled={exportBusy !== null || anyImportBusy}
            onClick={() => importFileInputRef.current?.click()}
            className="w-full sm:w-auto"
          >
            <Upload className="size-4" aria-hidden />
            Import wallet backup
          </DesignButton>
        </div>

        <LabBackupControls
          labDataBackup={labDataBackup}
          blockExport={exportBusy === 'wallet' || exportBusy === 'report'}
          blockImport={importBusy}
        />
        </div>

        {migrationReportExists ? (
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-start">
            <DesignButton
              type="button"
              appearance="secondary"
              disabled={exportBusy !== null}
              onClick={() => void exportMigrationReport()}
              className="w-full shrink-0 sm:w-auto"
            >
              <FileWarning className="size-4" aria-hidden />
              Export migration error report
            </DesignButton>
            <DesignCardDescription className="sm:min-w-0 sm:flex-1">
              Send this file to the project maintainer for diagnosis when your deployment lists
              contact details under Settings → Developer contact.
            </DesignCardDescription>
          </div>
        ) : null}
      </DesignCardContent>
    </DesignCard>
  )
}
