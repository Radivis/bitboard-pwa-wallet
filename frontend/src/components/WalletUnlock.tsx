import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { Lock } from 'lucide-react'
import { toast } from 'sonner'
import { DialogDescription } from '@/components/ui/dialog'
import { PasswordInput } from '@/components/ui/password-input'
import { Label } from '@/components/ui/label'
import { LoadingSpinner } from '@/components/LoadingSpinner'
import { DesignButton } from '@/components/design/DesignButton'
import { DesignModal } from '@/components/design/DesignModal'
import { useWalletStore } from '@/stores/walletStore'
import { orchestrateManualUnlock } from '@/lib/wallet/lifecycle/lock-lifecycle-orchestrator'
import { navigateAwayFromWalletUnlockPrompt } from '@/lib/shared/app-router'
import { reportWalletSyncError } from '@/lib/wallet/wallet-sync-error-toast'
import { toUserFriendlyWalletSecretsError } from '@/lib/wallet/wallet-secrets-error-messages'

const UNLOCK_WALLET_FORM_ID = 'unlock-wallet-form'

interface WalletUnlockProps {
  walletName?: string
  /** When adding a wallet from setup while the session is locked, use setup-specific copy and navigation. */
  variant?: 'default' | 'setup'
  /**
   * When set, closing the dialog invokes this instead of navigating away (e.g. inline unlock on Settings).
   */
  onDismiss?: () => void
  /** Called after password unlock and wallet load succeed. */
  onUnlockSuccess?: () => void
}

export function WalletUnlock({
  walletName,
  variant = 'default',
  onDismiss,
  onUnlockSuccess,
}: WalletUnlockProps) {
  const [password, setPassword] = useState('')
  const navigate = useNavigate()

  const activeWalletId = useWalletStore((walletState) => walletState.activeWalletId)
  const networkMode = useWalletStore((walletState) => walletState.networkMode)
  const addressType = useWalletStore((walletState) => walletState.addressType)
  const accountId = useWalletStore((walletState) => walletState.accountId)

  const handleClose = () => {
    if (onDismiss) {
      onDismiss()
      return
    }
    if (variant === 'setup') {
      navigate({ to: '/setup' })
      return
    }
    navigateAwayFromWalletUnlockPrompt()
  }

  const [unlockErrorMessage, setUnlockErrorMessage] = useState<string | null>(null)

  const unlockMutation = useMutation({
    mutationFn: async (walletPassword: string) => {
      setUnlockErrorMessage(null)
      if (!activeWalletId) throw new Error('No active wallet')

      await orchestrateManualUnlock({
        walletId: activeWalletId,
        networkMode,
        addressType,
        accountId,
        password: walletPassword,
        onSyncError: (err) => reportWalletSyncError('unlock-background-sync', err),
      })
    },
    onSuccess: () => {
      onUnlockSuccess?.()
    },
    onError: (err) => {
      const message = toUserFriendlyWalletSecretsError(err)
      setUnlockErrorMessage(message)
      toast.error(message)
    },
  })

  return (
    <DesignModal
      isOpen
      isModal
      onOpenChange={() => {}}
      onCancel={handleClose}
      title={
        <span className="inline-flex min-w-0 items-center">
          <Lock className="mr-2 h-5 w-5 shrink-0" />
          <span className="min-w-0">
            {variant === 'setup' ? 'Unlock to continue' : 'Unlock Wallet'}
          </span>
        </span>
      }
      onInteractOutside={(e) => e.preventDefault()}
      footer={
        unlockMutation.isPending ? undefined : (
          <DesignButton type="submit" form={UNLOCK_WALLET_FORM_ID} disabled={!password}>
            Unlock
          </DesignButton>
        )
      }
    >
      <>
        <DialogDescription>
          {variant === 'setup'
            ? 'Enter your Bitcoin Codex app password to unlock an existing wallet before you add or import another.'
            : walletName
              ? `Enter your Bitcoin Codex app password to unlock "${walletName}".`
              : 'Enter your Bitcoin Codex app password to unlock your wallet.'}
        </DialogDescription>

        <form
          id={UNLOCK_WALLET_FORM_ID}
          onSubmit={(e) => {
            e.preventDefault()
            if (!password || unlockMutation.isPending) return
            unlockMutation.mutate(password)
          }}
          className="space-y-4"
        >
          <div className="space-y-2">
            <Label htmlFor="unlock-password">Bitcoin Codex app password</Label>
            <PasswordInput
              id="unlock-password"
              passwordKind="app"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your Bitcoin Codex app password"
              disabled={unlockMutation.isPending}
              autoFocus
              notifications={
                unlockErrorMessage != null
                  ? [{ type: 'error', message: unlockErrorMessage }]
                  : undefined
              }
            />
          </div>

          {unlockMutation.isPending ? <LoadingSpinner text="Unlocking wallet..." /> : null}
        </form>
      </>
    </DesignModal>
  )
}
