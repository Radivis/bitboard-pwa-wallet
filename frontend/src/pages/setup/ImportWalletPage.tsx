import { useState, useMemo, useEffect } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useMutation } from '@tanstack/react-query'
import { CheckCircle2, XCircle, Loader2 } from 'lucide-react'
import { Label } from '@/components/ui/label'
import { DesignButton } from '@/components/design/DesignButton'
import { DesignTextarea } from '@/components/design/DesignTextarea'
import {
  DesignCard,
  DesignCardContent,
  DesignCardDescription,
  DesignCardHeader,
  DesignCardTitle,
} from '@/components/design/DesignCard'

import { LoadingSpinner } from '@/components/LoadingSpinner'
import { EnterAppPasswordModal } from '@/components/EnterAppPasswordModal'
import { SetupCardActions } from '@/components/setup/SetupCardActions'
import { SetupFlowHeading } from '@/components/setup/SetupFlowHeading'
import { SetupNewWalletGate } from '@/components/setup/SetupNewWalletGate'
import { getDatabase } from '@/db/database'
import { useCryptoStore } from '@/stores/cryptoStore'
import { UndecryptableStoredMnemonicBanner } from '@/components/setup/UndecryptableStoredMnemonicBanner'
import {
  findWalletWithSameMnemonic,
  mnemonicAlreadyUsedErrorMessage,
  StoredMnemonicUndecryptableError,
} from '@/lib/wallet/mnemonic-already-used'
import { newWalletPersistFieldsFromEncryptResult } from '@/lib/wallet/new-wallet'
import { normalizeMnemonic } from '@/lib/wallet/normalize-mnemonic'
import { isWalletSecretsSessionActive } from '@/lib/wallet/wallet-secrets-session'
import {
  completeNewWalletSetup,
  toastNewWalletFlowError,
  usePersistAndActivateNewWallet,
  usePrepareNewWalletEncryption,
} from '@/pages/setup/use-new-wallet-setup'

export function ImportWalletPage() {
  const navigate = useNavigate()
  const [mnemonicInput, setMnemonicInput] = useState('')
  const [validating, setValidating] = useState(false)
  const [isValid, setIsValid] = useState<boolean | null>(null)
  const [confirmPasswordOpen, setConfirmPasswordOpen] = useState(false)
  const [undecryptableWallet, setUndecryptableWallet] = useState<{
    walletId: number
    walletName: string | null
  } | null>(null)

  const validateMnemonic = useCryptoStore((cryptoState) => cryptoState.validateMnemonic)
  const importWalletAndEncryptSecrets = useCryptoStore((cryptoState) => cryptoState.importWalletAndEncryptSecrets)
  const prepareNewWalletEncryptionCall = usePrepareNewWalletEncryption()
  const persistNewWallet = usePersistAndActivateNewWallet()

  const mnemonic = useMemo(() => normalizeMnemonic(mnemonicInput), [mnemonicInput])

  const wordCount = useMemo(() => mnemonic.split(' ').filter(Boolean).length, [mnemonic])

  useEffect(() => {
    if (wordCount !== 12 && wordCount !== 24) {
      setIsValid(null)
      return
    }

    const timer = setTimeout(async () => {
      try {
        setValidating(true)
        const mnemonicIsValid = await validateMnemonic(mnemonic)
        setIsValid(mnemonicIsValid)
      } catch {
        setIsValid(false)
      } finally {
        setValidating(false)
      }
    }, 500)

    return () => clearTimeout(timer)
  }, [mnemonic, wordCount, validateMnemonic])

  const canRestore = isValid === true

  const restoreMutation = useMutation({
    mutationFn: async (appPassword?: string) => {
      if (!canRestore) throw new Error('Invalid input')

      const encryptionTarget = await prepareNewWalletEncryptionCall(appPassword)
      const existingWallet = await findWalletWithSameMnemonic(getDatabase(), mnemonic)
      if (existingWallet) {
        throw new Error(mnemonicAlreadyUsedErrorMessage(existingWallet.name))
      }

      const importWalletOutcome = await importWalletAndEncryptSecrets({
        mnemonic,
        ...encryptionTarget,
      })

      setMnemonicInput('')

      await persistNewWallet({
        ...newWalletPersistFieldsFromEncryptResult(importWalletOutcome),
        markNoMnemonicBackup: false,
      })
    },
    onMutate: () => {
      setUndecryptableWallet(null)
    },
    onSuccess: () => {
      setMnemonicInput('')
      completeNewWalletSetup(navigate, 'Wallet imported successfully!')
    },
    onError: (err) => {
      if (err instanceof StoredMnemonicUndecryptableError) {
        setUndecryptableWallet({ walletId: err.walletId, walletName: err.walletName })
        return
      }
      toastNewWalletFlowError(err, 'Failed to import wallet')
    },
  })

  const startRestore = async () => {
    if (!(await isWalletSecretsSessionActive())) {
      setConfirmPasswordOpen(true)
      return
    }
    restoreMutation.mutate(undefined)
  }

  return (
    <SetupNewWalletGate>
      <div className="space-y-4">
        <SetupFlowHeading title="Import Wallet" />

        {undecryptableWallet != null && (
          <UndecryptableStoredMnemonicBanner
            walletId={undecryptableWallet.walletId}
            walletName={undecryptableWallet.walletName}
          />
        )}

        <DesignCard>
          <DesignCardHeader>
            <DesignCardTitle>Enter Seed Phrase</DesignCardTitle>
            <DesignCardDescription>
              Enter your 12 or 24-word seed phrase to restore your wallet.
            </DesignCardDescription>
          </DesignCardHeader>
          <DesignCardContent>
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault()
                void startRestore()
              }}
            >
              <div className="space-y-2">
                <Label htmlFor="mnemonic-input">Seed Phrase</Label>
                <DesignTextarea
                  id="mnemonic-input"
                  value={mnemonicInput}
                  onChange={(e) => setMnemonicInput(e.target.value)}
                  placeholder="Enter your seed words separated by spaces..."
                  rows={4}
                  disabled={restoreMutation.isPending}
                />
                <div className="design-type-regular flex items-center gap-2">
                  <DesignCardDescription className="inline">
                    {wordCount} / {wordCount > 12 ? 24 : 12} words
                  </DesignCardDescription>
                  {validating && (
                    <span className="flex items-center gap-1 text-muted-foreground">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      Validating...
                    </span>
                  )}
                  {isValid === true && !validating && (
                    <span className="flex items-center gap-1 text-green-600">
                      <CheckCircle2 className="h-3 w-3" />
                      Valid mnemonic
                    </span>
                  )}
                  {isValid === false && !validating && (
                    <span className="flex items-center gap-1 text-[var(--design-status-error-foreground)]">
                      <XCircle className="h-3 w-3" />
                      Invalid mnemonic
                    </span>
                  )}
                </div>
              </div>

              {restoreMutation.isPending ? (
                <LoadingSpinner text="Restoring wallet..." />
              ) : (
                <SetupCardActions>
                  <DesignButton type="submit" className="w-full" disabled={!canRestore}>
                    Restore Wallet
                  </DesignButton>
                </SetupCardActions>
              )}
            </form>
          </DesignCardContent>
        </DesignCard>

        <EnterAppPasswordModal
          open={confirmPasswordOpen}
          onOpenChange={setConfirmPasswordOpen}
          onCancel={() => setConfirmPasswordOpen(false)}
          onConfirm={(appPassword: string | undefined) => {
            setConfirmPasswordOpen(false)
            restoreMutation.mutate(appPassword)
          }}
          isBusy={restoreMutation.isPending}
          title="Enter app password"
          description="Enter your Bitcoin Codex app password to encrypt your imported wallet."
          submitLabel="Restore wallet"
          loadingText="Restoring wallet..."
        />
      </div>
    </SetupNewWalletGate>
  )
}
