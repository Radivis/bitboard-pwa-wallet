import { useState, useEffect } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { KeyRound } from 'lucide-react'
import { DialogDescription } from '@/components/ui/dialog'
import { DesignButton } from '@/components/design/DesignButton'
import { DesignModal } from '@/components/design/DesignModal'
import { beginWalletSecretsSession } from '@/lib/wallet/wallet-secrets-session'
import {
  AppPasswordFields,
  isNewAppPasswordValid,
} from '@/components/AppPasswordFields'
import { AppPasswordFundsLossWarning } from '@/components/AppPasswordFundsLossWarning'
import { NearZeroSecurityOptIn } from '@/components/NearZeroSecurityOptIn'
import { sectionGapClassName } from '@/components/design/section-gap'

const SET_APP_PASSWORD_FIELDS_CONFIG = {
  ids: {
    newPassword: 'app-password',
    confirmPassword: 'app-confirm-password',
  },
  infoIds: {
    passwordLabel: 'set-app-password-label',
    strength: 'set-app-password-strength',
  },
} as const

const SET_APP_PASSWORD_FORM_ID = 'set-app-password-form'

interface SetAppPasswordModalProps {
  open: boolean
  /** Called after the secrets session has been started successfully. */
  onSessionStarted?: () => void
}

/**
 * Blocking first-run dialog: set the Bitcoin Codex app password before any wallet exists.
 * On success, starts the encryption-worker secrets session (same secret used to encrypt all wallets).
 */
export function SetAppPasswordModal({ open, onSessionStarted }: SetAppPasswordModalProps) {
  const navigate = useNavigate()
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      setPassword('')
      setConfirmPassword('')
      setIsSubmitting(false)
      setSubmitError(null)
    }
  }, [open])

  const passwordsValid = isNewAppPasswordValid(password, confirmPassword)

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!passwordsValid || isSubmitting) return
    void (async () => {
      setIsSubmitting(true)
      setSubmitError(null)
      try {
        await beginWalletSecretsSession(password)
        onSessionStarted?.()
      } catch (err) {
        const message =
          err instanceof Error && err.message
            ? err.message
            : 'Failed to set app password. Please try again.'
        setSubmitError(message)
      } finally {
        setIsSubmitting(false)
      }
    })()
  }

  const handleBackToSetup = () => {
    navigate({ to: '/wallet/setup' })
  }

  return (
    <DesignModal
      isOpen={open}
      onOpenChange={() => {}}
      onCancel={handleBackToSetup}
      title={
        <>
          <KeyRound className="mt-0.5 h-5 w-5 shrink-0" />
          <span className="min-w-0">Set Bitcoin Codex app password</span>
        </>
      }
      closeAriaLabel="Back to setup"
      onInteractOutside={(e) => e.preventDefault()}
      onEscapeKeyDown={(e) => e.preventDefault()}
      footer={
        <>
          <DesignButton appearance="secondary" asChild>
            <Link to="/wallet/setup">Back to setup</Link>
          </DesignButton>
          <DesignButton
            type="submit"
            form={SET_APP_PASSWORD_FORM_ID}
            disabled={!passwordsValid || isSubmitting}
          >
            Continue
          </DesignButton>
        </>
      }
    >
      <div className={`flex flex-col ${sectionGapClassName}`}>
        <div className="flex flex-col gap-4">
        <DialogDescription className="w-full max-w-none text-left">
          Choose a password for this browser. It encrypts all wallets you store in Bitcoin Codex on this
          device.{' '}
          <span className="design-type-emphasis">
            Use Infomode (question mark button above) to get more information about parts of this form
            by tapping them.
          </span>
        </DialogDescription>

        <AppPasswordFundsLossWarning />

        <form id={SET_APP_PASSWORD_FORM_ID} onSubmit={handleSubmit} className="space-y-4">
          <AppPasswordFields
            config={SET_APP_PASSWORD_FIELDS_CONFIG}
            newPassword={password}
            confirmPassword={confirmPassword}
            onNewPasswordChange={setPassword}
            onConfirmPasswordChange={setConfirmPassword}
          />

          {submitError != null && (
            <p className="design-type-regular text-[var(--design-status-error-foreground)]">{submitError}</p>
          )}
        </form>
        </div>

        <NearZeroSecurityOptIn onSessionStarted={onSessionStarted} />
      </div>
    </DesignModal>
  )
}
