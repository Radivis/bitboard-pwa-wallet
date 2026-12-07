import { useEffect, useState } from 'react'
import { Lock } from 'lucide-react'
import { DialogDescription } from '@/components/ui/dialog'
import { DesignButton } from '@/components/design/DesignButton'
import { DesignModal } from '@/components/design/DesignModal'
import { PasswordInput } from '@/components/ui/password-input'
import { Label } from '@/components/ui/label'
import { LoadingSpinner } from '@/components/LoadingSpinner'

const ENTER_APP_PASSWORD_FORM_ID = 'enter-app-password-form'

interface ConfirmAppPasswordModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCancel: () => void
  onConfirm: (password: string) => void
  isBusy?: boolean
  title?: string
  description?: string
  submitLabel?: string
  loadingText?: string
  error?: string | null
}

export function EnterAppPasswordModal({
  open,
  onOpenChange,
  onCancel,
  onConfirm,
  isBusy = false,
  title = 'Enter app password',
  description = 'Enter your Bitcoin Codex app password to continue.',
  submitLabel = 'Continue',
  loadingText = 'Working…',
  error = null,
}: ConfirmAppPasswordModalProps) {
  const [password, setPassword] = useState('')

  useEffect(() => {
    if (!open) {
      setPassword('')
    }
  }, [open])

  const handleClose = () => {
    if (isBusy) return
    onCancel()
    onOpenChange(false)
  }

  return (
    <DesignModal
      isOpen={open}
      isModal
      onOpenChange={(nextOpen) => {
        if (!nextOpen) handleClose()
        else onOpenChange(nextOpen)
      }}
      onCancel={handleClose}
      title={
        <>
          <Lock className="mt-0.5 h-5 w-5 shrink-0" />
          <span className="min-w-0">{title}</span>
        </>
      }
      onInteractOutside={(e) => {
        if (isBusy) e.preventDefault()
      }}
      footer={
        isBusy ? undefined : (
          <DesignButton type="submit" form={ENTER_APP_PASSWORD_FORM_ID} disabled={!password}>
            {submitLabel}
          </DesignButton>
        )
      }
    >
      <>
        <DialogDescription>{description}</DialogDescription>

        <form
          id={ENTER_APP_PASSWORD_FORM_ID}
          onSubmit={(e) => {
            e.preventDefault()
            if (!password || isBusy) return
            onConfirm(password)
          }}
          className="space-y-4"
        >
          <div className="space-y-2">
            <Label htmlFor="confirm-app-password">Bitcoin Codex app password</Label>
            <PasswordInput
              id="confirm-app-password"
              passwordKind="app"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your Bitcoin Codex app password"
              disabled={isBusy}
              autoFocus
            />
            {error ? (
              <p className="design-type-regular text-destructive">{error}</p>
            ) : null}
          </div>

          {isBusy ? <LoadingSpinner text={loadingText} /> : null}
        </form>
      </>
    </DesignModal>
  )
}
