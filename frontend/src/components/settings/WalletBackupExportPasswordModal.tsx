import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, Loader2 } from 'lucide-react'
import { DialogDescription } from '@/components/ui/dialog'
import { DesignModal } from '@/components/design/DesignModal'
import { DesignButton } from '@/components/design/DesignButton'
import { PasswordInput } from '@/components/ui/password-input'
import { Label } from '@/components/ui/label'
import { APP_PASSWORD_MIN_LENGTH } from '@/lib/shared/app-password-policy'
import { DesignCardDescription } from '@/components/design/DesignCard'
import type { InputNotification } from '@/components/design/DesignInput'

export type AppPasswordCompareResult =
  | { match: true; skipped: false }
  | { match: false; skipped: false }
  | { match: false; skipped: true }

interface WalletBackupExportPasswordModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCancel: () => void
  /** Called with the password the user entered to authorize signing. */
  onConfirm: (password: string) => void | Promise<void>
  isBusy: boolean
  /**
   * After both password fields match, verifies the signing password against the app password
   * (same check as decrypting wallet secrets). Not called when fields do not match.
   */
  checkSigningPasswordMatchesAppPassword: (
    password: string,
  ) => Promise<AppPasswordCompareResult>
}

export function WalletBackupExportPasswordModal({
  open,
  onOpenChange,
  onCancel,
  onConfirm,
  isBusy,
  checkSigningPasswordMatchesAppPassword,
}: WalletBackupExportPasswordModalProps) {
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [comparePending, setComparePending] = useState(false)
  const [compareResult, setCompareResult] = useState<AppPasswordCompareResult | null>(null)
  const compareGenerationRef = useRef(0)
  const pwdId = useId()
  const confirmPwdId = useId()

  const passwordsMatch = password === confirmPassword
  const meetsMinLength = password.length >= APP_PASSWORD_MIN_LENGTH
  const canCompare =
    password.length > 0 &&
    confirmPassword.length > 0 &&
    passwordsMatch &&
    meetsMinLength

  const canSubmit = canCompare && !comparePending && compareResult !== null
  const confirmPasswordNotifications = confirmFieldNotifications({
    password,
    confirmPassword,
    passwordsMatch,
    meetsMinLength,
  })

  useEffect(() => {
    if (!open) {
      setPassword('')
      setConfirmPassword('')
      setComparePending(false)
      setCompareResult(null)
      compareGenerationRef.current += 1
    }
  }, [open])

  useEffect(() => {
    if (!open || !canCompare) {
      setComparePending(false)
      setCompareResult(null)
      return
    }

    const compareGeneration = ++compareGenerationRef.current
    setComparePending(true)
    setCompareResult(null)

    void (async () => {
      try {
        const result = await checkSigningPasswordMatchesAppPassword(password)
        if (compareGenerationRef.current !== compareGeneration) return
        setCompareResult(result)
      } catch {
        if (compareGenerationRef.current !== compareGeneration) return
        setCompareResult({ match: false, skipped: false })
      } finally {
        if (compareGenerationRef.current === compareGeneration) {
          setComparePending(false)
        }
      }
    })()
  }, [open, canCompare, password, confirmPassword, checkSigningPasswordMatchesAppPassword])

  const handleCancel = useCallback(() => {
    setPassword('')
    setConfirmPassword('')
    setComparePending(false)
    setCompareResult(null)
    compareGenerationRef.current += 1
    onCancel()
  }, [onCancel])

  return (
    <DesignModal
      isOpen={open}
      onOpenChange={onOpenChange}
      title="Sign wallet backup"
      onCancel={handleCancel}
      isBlockDismissed={isBusy}
      footer={() => (
        <>
          <DesignButton type="button" appearance="secondary" disabled={isBusy} onClick={handleCancel}>
            Cancel
          </DesignButton>
          <DesignButton
            type="button"
            disabled={isBusy || !canSubmit}
            onClick={() => void onConfirm(password)}
          >
            {isBusy ? 'Signing…' : 'Sign and export'}
          </DesignButton>
        </>
      )}
    >
      <DialogDescription asChild>
        <div className="design-type-regular space-y-3 text-left text-foreground">
          <p>
            This export is cryptographically signed. Use a <strong>strong</strong> password for
            signing—ideally your <strong>current Bitcoin Codex app password</strong>, so you only have one
            secret to remember when you restore this backup later.
          </p>
          <p>
            Enter that password twice below (at least {APP_PASSWORD_MIN_LENGTH} characters, same as
            Bitcoin Codex app passwords). Repeating it catches typos; you will need the{' '}
            <em>exact</em> same password to verify the backup on import.
          </p>
          <DesignCardDescription>
            The ZIP contains your wallet database plus a small manifest file used to check integrity.
          </DesignCardDescription>
        </div>
      </DialogDescription>
      <div className="mt-4 space-y-4">
        <div className="space-y-2">
          <Label htmlFor={pwdId}>Password for signing</Label>
          <PasswordInput
            id={pwdId}
            passwordKind="export"
            minLength={APP_PASSWORD_MIN_LENGTH}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={isBusy}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor={confirmPwdId}>Confirm password</Label>
          <PasswordInput
            id={confirmPwdId}
            passwordKind="export"
            nameSuffix="confirm"
            minLength={APP_PASSWORD_MIN_LENGTH}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            disabled={isBusy}
            notifications={confirmPasswordNotifications}
          />
        </div>
        {canCompare ? (
          <div className="space-y-2" aria-live="polite">
            {comparePending ? (
              <DesignCardDescription className="flex items-center gap-2">
                <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden />
                Checking against your Bitcoin Codex app password…
              </DesignCardDescription>
            ) : compareResult?.skipped ? (
              <DesignCardDescription>
                Could not compare to the app password (no wallet selected). You can still export; use
                a password you will remember for import verification.
              </DesignCardDescription>
            ) : compareResult?.match ? (
              <p
                className="design-type-emphasis flex items-center gap-2 text-green-700 dark:text-green-400"
                role="status"
              >
                <CheckCircle2 className="size-4 shrink-0" aria-hidden />
                Same as your Bitcoin Codex app password for this wallet.
              </p>
            ) : (
              <p
                className="design-type-emphasis flex items-start gap-2 text-[var(--design-status-error-foreground)]"
                role="status"
              >
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>
                  This password does not match your Bitcoin Codex app password. You can still export, but
                  you will need this signing password (not the app password) to verify the backup on
                  import.
                </span>
              </p>
            )}
          </div>
        ) : null}
      </div>
    </DesignModal>
  )
}

function confirmFieldNotifications(fields: {
  password: string
  confirmPassword: string
  passwordsMatch: boolean
  meetsMinLength: boolean
}): InputNotification[] {
  const bothFilled = fields.password.length > 0 && fields.confirmPassword.length > 0
  if (!bothFilled) return []
  if (!fields.passwordsMatch) {
    return [{ type: 'error', message: 'Passwords do not match.' }]
  }
  if (!fields.meetsMinLength) {
    return [
      {
        type: 'error',
        message: `Use at least ${APP_PASSWORD_MIN_LENGTH} characters (Bitcoin Codex’s minimum app password length).`,
      },
    ]
  }
  return []
}
