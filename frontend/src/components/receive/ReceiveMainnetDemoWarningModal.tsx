import { DesignModal } from '@/components/design/DesignModal'
import { DesignButton } from '@/components/design/DesignButton'
import { DialogDescription } from '@/components/ui/dialog'
import { DesignCardDescription } from '@/components/design/DesignCard'


interface ReceiveMainnetDemoWarningModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

/**
 * Shown on /wallet/receive when the committed network is Mainnet. Overlay/Escape are blocked;
 * user must tap OK.
 */
export function ReceiveMainnetDemoWarningModal({
  open,
  onOpenChange,
}: ReceiveMainnetDemoWarningModalProps) {
  return (
    <DesignModal
      isOpen={open}
      onOpenChange={onOpenChange}
      onCancel={() => onOpenChange(false)}
      title="Early beta (Mainnet)"
      isCloseButtonHidden
      onInteractOutside={(e) => e.preventDefault()}
      onEscapeKeyDown={(e) => e.preventDefault()}
      footer={(requestClose) => (
        <DesignButton type="button" onClick={requestClose}>
          OK
        </DesignButton>
      )}
    >
      <DesignCardDescription className="space-y-3">
        <DialogDescription className="sr-only">
          Warning that Bitcoin Codex is in early beta on Mainnet and funds are not secure.
        </DialogDescription>
        <p>
          <strong className="text-foreground">Bitcoin Codex is still in early beta.</strong>
        </p>
        <p>
          Funds in this wallet must{' '}
          <strong className="text-foreground">under no circumstances</strong> be considered
          secure. Please only use minimal amounts for testing and experimentation.
        </p>
      </DesignCardDescription>
    </DesignModal>
  )
}
