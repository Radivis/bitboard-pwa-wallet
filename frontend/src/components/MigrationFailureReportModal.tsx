import { useNavigate } from '@tanstack/react-router'
import { toast } from 'sonner'
import { DesignButton } from '@/components/design/DesignButton'
import { DesignModal } from '@/components/design/DesignModal'
import { DesignCardDescription } from '@/components/design/DesignCard'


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
      <div className="flex max-h-[min(50vh,420px)] flex-col gap-3 overflow-hidden">
        <DesignCardDescription>
          A diagnostic file was saved on this device. You can copy the report below or export the
          same file from Settings → Data Backups.
        </DesignCardDescription>
        <pre
          className="design-type-addresses min-h-0 flex-1 overflow-auto rounded-md border bg-muted/40 p-3 break-words whitespace-pre-wrap text-foreground"
          tabIndex={0}
        >
          {reportText}
        </pre>
      </div>
    </DesignModal>
  )
}
