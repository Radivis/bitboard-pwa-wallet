import {
  DesignCard,
  DesignCardContent,
  DesignCardHeader,
  DesignCardTitle,
} from '@/components/design/DesignCard'
import { LabBackupControls } from '@/components/lab/LabBackupControls'
import { useLabDataBackup } from '@/components/lab/use-lab-data-backup'

export function LabBackupsCard() {
  const labDataBackup = useLabDataBackup()

  return (
    <DesignCard>
      <DesignCardHeader>
        <DesignCardTitle>Lab backups</DesignCardTitle>
      </DesignCardHeader>
      <DesignCardContent className="gap-4">
        <LabBackupControls labDataBackup={labDataBackup} />
      </DesignCardContent>
    </DesignCard>
  )
}
