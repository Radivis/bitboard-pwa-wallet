import { useEffect, useState } from 'react'
import { DesignButton } from '@/components/design/DesignButton'
import { DesignModal } from '@/components/design/DesignModal'
import { DialogDescription } from '@/components/ui/dialog'
import { DesignCardDescription } from '@/components/design/DesignCard'


interface MainnetAccessConfirmModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: () => void
}

export function MainnetAccessConfirmModal({
  open,
  onOpenChange,
  onConfirm,
}: MainnetAccessConfirmModalProps) {
  const [acknowledgedRisks, setAcknowledgedRisks] = useState(false)

  useEffect(() => {
    if (open) {
      setAcknowledgedRisks(false)
    }
  }, [open])

  return (
    <DesignModal
      isOpen={open}
      onOpenChange={onOpenChange}
      onCancel={() => onOpenChange(false)}
      title="Mainnet access"
      optIn={{
        id: 'mainnet-access-ack',
        label: 'I understand the risks and have a seed phrase backup ready',
        checked: acknowledgedRisks,
        onChange: setAcknowledgedRisks,
      }}
      footer={(requestClose) => (
        <>
          <DesignButton type="button" appearance="secondary" onClick={requestClose}>
            Cancel
          </DesignButton>
          <DesignButton
            type="button"
            disabled={!acknowledgedRisks}
            onClick={() => {
              onConfirm()
              requestClose()
            }}
          >
            Activate access
          </DesignButton>
        </>
      )}
    >
      <DesignCardDescription className="space-y-4">
        <DialogDescription className="sr-only">
          Confirm that you understand Mainnet risks and have a seed phrase backup before
          enabling Mainnet access.
        </DialogDescription>
        <p>
          Bitcoin Codex is an <strong>early demo</strong>.
          Using real bitcoin on Mainnet is only appropriate for{' '}
          <strong>experienced Bitcoin users</strong>, and even
          then only with <strong>tiny amounts</strong>.
        </p>
        <p>
          <strong>Stability is not guaranteed</strong> during
          early beta phase. Safeguarding coins depends crucially on having a{' '}
          <strong>secure backup of your seed phrase</strong>.
        </p>
      </DesignCardDescription>
    </DesignModal>
  )
}
