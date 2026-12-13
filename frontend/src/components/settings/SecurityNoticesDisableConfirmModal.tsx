import { useEffect, useState } from 'react'
import { DesignButton } from '@/components/design/DesignButton'
import { DesignCardDescription } from '@/components/design/DesignCard'
import { DesignModal } from '@/components/design/DesignModal'
import { DialogDescription } from '@/components/ui/dialog'

interface SecurityNoticesDisableConfirmModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: () => void
}

export function SecurityNoticesDisableConfirmModal({
  open,
  onOpenChange,
  onConfirm,
}: SecurityNoticesDisableConfirmModalProps) {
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
      title="Turn off security notices"
      optIn={{
        id: 'security-notices-disable-ack',
        label: 'I understand that missing security notices is risky',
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
            Turn off security notices
          </DesignButton>
        </>
      )}
    >
      <DesignCardDescription className="space-y-4">
        <DialogDescription className="sr-only">
          Confirm that you understand missing security notices is risky before turning them off.
        </DialogDescription>
        <p>
          Security notices warn you about risks to this wallet. If you turn them off, Bitcoin Codex
          will not download them and will not show notices already stored.
        </p>
        <p>
          You may then miss a warning about a risk to this wallet. Turn them back on under Settings
          → Features to download them again.
        </p>
      </DesignCardDescription>
    </DesignModal>
  )
}
