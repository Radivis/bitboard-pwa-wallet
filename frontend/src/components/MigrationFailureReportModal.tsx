import { useNavigate } from '@tanstack/react-router'
import { toast } from 'sonner'
import { DesignBanner } from '@/components/design/DesignBanner'
import { DesignButton } from '@/components/design/DesignButton'
import { DesignModal } from '@/components/design/DesignModal'


interface MigrationFailureReportModalProps {
  isOpen: boolean
  reportText: string
  onOpenChange: (open: boolean) => void
}

/**
 * Shown when wallet DB health fails and a migration failure JSON file exists in OPFS.
 */
export function MigrationFailureReportModal({
  isOpen,
  reportText,
  onOpenChange,
}: MigrationFailureReportModalProps) {
  const navigate = useNavigate()

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(reportText)
      toast.success('Copied to clipboard.')
    } catch {
      toast.error('Could not copy. Select the text manually.')
    }
  }

  const handleGoToSettings = () => {
    onOpenChange(false)
    void navigate({
      to: '/settings/security',
      search: { section: 'data-backups' },
    })
  }

  return (
    <DesignModal
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      title="Wallet upgrade failed"
      onCancel={() => onOpenChange(false)}
      footer={() => (
        <>
          <DesignButton type="button" appearance="secondary" onClick={() => void handleCopy()}>
            Copy report
          </DesignButton>
          <DesignButton type="button" onClick={handleGoToSettings}>
            Go to Settings
          </DesignButton>
        </>
      )}
    >
      <DesignBanner
        status="error"
        title="Diagnostic report"
        description="A diagnostic file was saved on this device. You can copy the report below or export the same file from Settings → Data Backups."
        optionalContent={
          <pre
            className="design-type-addresses max-h-[min(40vh,320px)] overflow-auto break-words whitespace-pre-wrap"
            tabIndex={0}
          >
            {reportText}
          </pre>
        }
      />
    </DesignModal>
  )
}
