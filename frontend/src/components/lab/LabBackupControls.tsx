import { FlaskConical, Upload } from 'lucide-react'
import { ConfirmationDialog } from '@/components/ConfirmationDialog'
import { DesignButton } from '@/components/design/DesignButton'
import { LAB_DATA_BACKUP_DEVICE_NOTE } from '@/components/lab/lab-data-backup-copy'
import { useLabDataBackup } from '@/components/lab/use-lab-data-backup'
import { DesignCardDescription } from '../design/DesignCard'

type LabBackupControlsProps = {
  labDataBackup: ReturnType<typeof useLabDataBackup>
  /** Wallet or report export is in progress on the settings card. */
  blockExport?: boolean
  /** Wallet import is in progress on the settings card. */
  blockImport?: boolean
}

export function LabBackupControls({
  labDataBackup,
  blockExport = false,
  blockImport = false,
}: LabBackupControlsProps) {
  const {
    labFileExists,
    labExportBusy,
    labImportBusy,
    labImportWipeOpen,
    labImportFileInputRef,
    exportLab,
    onLabImportFilePick,
    cancelLabImportFlow,
    runLabImportAfterWipeConfirm,
  } = labDataBackup

  const exportDisabled = labFileExists === false || labExportBusy || blockExport
  const importDisabled = labExportBusy || labImportBusy || blockExport || blockImport

  return (
    <div className="flex flex-col gap-2">
      <DesignCardDescription>{LAB_DATA_BACKUP_DEVICE_NOTE}</DesignCardDescription>
      <input
        ref={labImportFileInputRef}
        type="file"
        accept=".zip,application/zip"
        className="hidden"
        aria-hidden
        onChange={(event) => void onLabImportFilePick(event)}
      />
      <ConfirmationDialog
        open={labImportWipeOpen}
        title="Replace local lab data?"
        message="This replaces the lab database on this device with the SQLite file from the ZIP. Lab backups are not signed—only continue if you trust this file. All current lab data on this device will be lost. The page will reload after import."
        confirmText="Continue"
        cancelText="Cancel"
        variant="destructive"
        onConfirm={() => {
          void runLabImportAfterWipeConfirm()
        }}
        onCancel={cancelLabImportFlow}
      />
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <DesignButton
          type="button"
          appearance="secondary"
          disabled={exportDisabled}
          onClick={() => void exportLab()}
          className="w-full sm:w-auto"
        >
          <FlaskConical className="size-4" aria-hidden />
          Export lab data
        </DesignButton>
        <DesignButton
          type="button"
          appearance="secondary"
          disabled={importDisabled}
          onClick={() => labImportFileInputRef.current?.click()}
          className="w-full sm:w-auto"
        >
          <Upload className="size-4" aria-hidden />
          Import lab backup
        </DesignButton>
        {labFileExists === false ? (
          <p className="design-type-regular text-muted-foreground sm:max-w-md">
            No lab database file yet. Open the Lab once to create local lab data, or import a lab
            backup ZIP.
          </p>
        ) : null}
      </div>
    </div>
  )
}
