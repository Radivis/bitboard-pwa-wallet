import { useState, useMemo, useCallback } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useMutation } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { DialogDescription } from '@/components/ui/dialog'
import { DesignButton } from '@/components/design/DesignButton'
import { DesignCardDescription } from '@/components/design/DesignCard'
import { DesignDestructiveButton } from '@/components/design/DesignDestructiveButton'
import { DesignModal } from '@/components/design/DesignModal'
import { InfomodeWrapper } from '@/components/infomode/InfomodeWrapper'
import { MnemonicGrid } from '@/components/MnemonicGrid'
import { LoadingSpinner } from '@/components/LoadingSpinner'
import { EnterAppPasswordModal } from '@/components/EnterAppPasswordModal'
import { SetupFlowHeading } from '@/components/setup/SetupFlowHeading'
import { SetupNewWalletGate } from '@/components/setup/SetupNewWalletGate'
import { useCryptoStore } from '@/stores/cryptoStore'
import {
  newWalletPersistFieldsFromEncryptResult,
} from '@/lib/wallet/new-wallet'
import { isWalletSecretsSessionActive } from '@/lib/wallet/wallet-secrets-session'
import {
  completeNewWalletSetup,
  toastNewWalletFlowError,
  usePersistAndActivateNewWallet,
  usePrepareNewWalletEncryption,
} from '@/pages/setup/use-new-wallet-setup'

type Step = 1 | 2 | 3

/** Number of random word positions asked during seed verification (step 3). */
const SEED_VERIFICATION_WORD_COUNT = 3

/** Stored after createWalletAndEncryptSecrets so we can persist in step 3 without keeping mnemonic. */
type CreateWalletPending = ReturnType<typeof newWalletPersistFieldsFromEncryptResult>

export function CreateWalletPage() {
  const navigate = useNavigate()
  const [step, setStep] = useState<Step>(1)
  const [wordCount, setWordCount] = useState<12 | 24>(12)
  const [mnemonicForBackup, setMnemonicForBackup] = useState('')
  const [pendingCreate, setPendingCreate] = useState<CreateWalletPending | null>(null)
  const [verificationWords, setVerificationWords] = useState<Record<number, string>>({})
  const [confirmPasswordOpen, setConfirmPasswordOpen] = useState(false)
  const [pendingCreateAction, setPendingCreateAction] = useState<
    'generate' | 'quickCreate' | null
  >(null)

  const createWalletAndEncryptSecrets = useCryptoStore((cryptoState) => cryptoState.createWalletAndEncryptSecrets)
  const prepareNewWalletEncryptionCall = usePrepareNewWalletEncryption()
  const persistNewWallet = usePersistAndActivateNewWallet()

  const words = useMemo(() => (mnemonicForBackup ? mnemonicForBackup.split(' ') : []), [mnemonicForBackup])

  const verificationIndices = useMemo(() => {
    if (words.length === 0) return []
    const indices: number[] = []
    const range = words.length
    while (indices.length < SEED_VERIFICATION_WORD_COUNT) {
      const randomWordIndex = Math.floor(Math.random() * range)
      if (!indices.includes(randomWordIndex)) indices.push(randomWordIndex)
    }
    return indices.sort((a, b) => a - b)
  }, [words.length])

  const verificationCorrect = useMemo(() => {
    if (verificationIndices.length === 0) return false
    return verificationIndices.every(
      (wordIndex) =>
        verificationWords[wordIndex]?.toLowerCase().trim() === words[wordIndex],
    )
  }, [verificationIndices, verificationWords, words])

  const runCreateWalletAndEncryptSecrets = useCallback(async (appPassword?: string) => {
    const encryptionTarget = await prepareNewWalletEncryptionCall(appPassword)
    return createWalletAndEncryptSecrets({
      ...encryptionTarget,
      wordCount,
    })
  }, [
    createWalletAndEncryptSecrets,
    prepareNewWalletEncryptionCall,
    wordCount,
  ])

  const createWalletMutation = useMutation({
    mutationFn: runCreateWalletAndEncryptSecrets,
    onSuccess: (createWalletOutcome) => {
      setMnemonicForBackup(createWalletOutcome.mnemonicForBackup)
      setPendingCreate(newWalletPersistFieldsFromEncryptResult(createWalletOutcome))
      setStep(2)
    },
    onError: (err) => {
      toastNewWalletFlowError(err, 'Failed to create wallet')
    },
  })

  const [skipBackupWarningOpen, setSkipBackupWarningOpen] = useState(false)

  const quickCreateWalletMutation = useMutation({
    mutationFn: async (appPassword?: string) => {
      const createWalletOutcome = await runCreateWalletAndEncryptSecrets(appPassword)
      await persistNewWallet({
        ...newWalletPersistFieldsFromEncryptResult(createWalletOutcome),
        markNoMnemonicBackup: true,
      })
    },
    onSuccess: () => {
      setSkipBackupWarningOpen(false)
      completeNewWalletSetup(navigate, 'Wallet created successfully!')
    },
    onError: (err) => {
      toastNewWalletFlowError(err, 'Failed to create wallet')
    },
  })

  const requestAppPasswordForCreate = useCallback(
    async (action: 'generate' | 'quickCreate') => {
      if (await isWalletSecretsSessionActive()) {
        if (action === 'generate') {
          createWalletMutation.mutate(undefined)
        } else {
          quickCreateWalletMutation.mutate(undefined)
        }
        return
      }
      setPendingCreateAction(action)
      setConfirmPasswordOpen(true)
    },
    [createWalletMutation, quickCreateWalletMutation],
  )

  const finishCreateMutation = useMutation({
    mutationFn: async () => {
      if (!pendingCreate) throw new Error('No pending create')
      setMnemonicForBackup('')
      await persistNewWallet({
        ...pendingCreate,
        markNoMnemonicBackup: false,
      })
      setPendingCreate(null)
    },
    onSuccess: () => {
      completeNewWalletSetup(navigate, 'Wallet created successfully!')
    },
    onError: (err) => {
      toastNewWalletFlowError(err, 'Failed to save wallet')
    },
  })

  const handleEnterAppPassword = (appPassword: string) => {
    setConfirmPasswordOpen(false)
    const action = pendingCreateAction
    setPendingCreateAction(null)
    if (action === 'quickCreate') {
      quickCreateWalletMutation.mutate(appPassword)
      return
    }
    createWalletMutation.mutate(appPassword)
  }

  return (
    <SetupNewWalletGate>
      <div className="space-y-4">
        <SetupFlowHeading
          title="Create Wallet"
          trailing={
            <DesignCardDescription className="ml-auto">
              Step {step} of 3
            </DesignCardDescription>
          }
        />

        {step === 1 && (
          <>
            <StepWordCountGenerate
              wordCount={wordCount}
              setWordCount={setWordCount}
              loading={
                createWalletMutation.isPending || quickCreateWalletMutation.isPending
              }
              onSubmit={() => void requestAppPasswordForCreate('generate')}
              onOpenSkipBackupWarning={() => setSkipBackupWarningOpen(true)}
            />
            <DesignModal
              isOpen={skipBackupWarningOpen}
              onOpenChange={setSkipBackupWarningOpen}
              onCancel={() => {}}
              title="Quick start without viewing backup"
              footer={(requestClose) => (
                <>
                  <DesignButton type="button" appearance="secondary" onClick={requestClose}>
                    Abort
                  </DesignButton>
                  <DesignButton
                    type="button"
                    disabled={quickCreateWalletMutation.isPending}
                    onClick={() => void requestAppPasswordForCreate('quickCreate')}
                  >
                    Understood! Proceed!
                  </DesignButton>
                </>
              )}
            >
              <DialogDescription asChild>
                <div className="design-type-regular space-y-3 text-left text-foreground">
                  <p>
                    This quick start option still creates a seed phrase and stores it encrypted on this
                    device, but it will not be shown here. You can view it and back it up later from{' '}
                    <strong>Wallet → Management</strong> — doing so is strongly recommended.
                  </p>
                  <p>
                    It is <strong>much safer</strong> to make a backup of the seed phrase immediately
                    using &quot;Generate &amp; Continue&quot; instead.
                  </p>
                  <p className="design-type-emphasis text-destructive">
                    If you skip writing down your seed phrase, permanent loss of funds is highly likely
                    if you lose this device, damage your data, or forget your Bitcoin Codex app password —
                    treat total loss as the expected outcome.
                  </p>
                </div>
              </DialogDescription>
            </DesignModal>
          </>
        )}

        {step === 2 && (
          <StepBackup words={words} onContinue={() => setStep(3)} />
        )}

        <EnterAppPasswordModal
          open={confirmPasswordOpen}
          onOpenChange={setConfirmPasswordOpen}
          onCancel={() => {
            setConfirmPasswordOpen(false)
            setPendingCreateAction(null)
          }}
          onConfirm={handleEnterAppPassword}
          isBusy={createWalletMutation.isPending || quickCreateWalletMutation.isPending}
          title="Enter app password"
          description="Enter your Bitcoin Codex app password to encrypt your new wallet."
          submitLabel={pendingCreateAction === 'quickCreate' ? 'Create wallet' : 'Generate wallet'}
          loadingText="Generating wallet..."
        />

        {step === 3 && (
          <StepVerify
            verificationIndices={verificationIndices}
            verificationWords={verificationWords}
            setVerificationWords={setVerificationWords}
            isCorrect={verificationCorrect}
            loading={finishCreateMutation.isPending}
            onConfirm={() => finishCreateMutation.mutate()}
          />
        )}
      </div>
    </SetupNewWalletGate>
  )
}

function StepWordCountGenerate({
  wordCount,
  setWordCount,
  loading,
  onSubmit,
  onOpenSkipBackupWarning,
}: {
  wordCount: 12 | 24
  setWordCount: (wc: 12 | 24) => void
  loading: boolean
  onSubmit: () => void
  onOpenSkipBackupWarning: () => void
}) {
  const seedPhraseInfoTitle = 'Seed phrase'
  const seedPhraseInfoText =
    'A seed phrase is an ordered list of everyday words that encodes your wallet’s master secret. It’s the usual way to make a simple, memorable backup you can write on paper. Bitcoin Codex follows the same industry-standard format (BIP39) that most Bitcoin wallets use, so the same words can typically restore your wallet in another trusted app—not just here.'

  return (
    <Card>
      <CardHeader>
        <CardTitle>Create Wallet</CardTitle>
        <DesignCardDescription>
          Choose{' '}
          <InfomodeWrapper
            as="span"
            infoId="create-wallet-step1-seed-phrase-in-description-a"
            infoTitle={seedPhraseInfoTitle}
            infoText={seedPhraseInfoText}
          >
            seed phrase
          </InfomodeWrapper>{' '}
          length. The{' '}
          <InfomodeWrapper
            as="span"
            infoId="create-wallet-step1-seed-phrase-in-description-b"
            infoTitle={seedPhraseInfoTitle}
            infoText={seedPhraseInfoText}
          >
            seed phrase
          </InfomodeWrapper>{' '}
          will be generated and shown on the next step.
        </DesignCardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <Label>
            <InfomodeWrapper
              as="span"
              infoId="create-wallet-step1-word-count-label"
              infoTitle="Word count"
              infoText="Whether you pick 12 or 24 words barely changes how strong your wallet is—the generator uses enough randomness either way. This choice is mostly about how long you want your written backup to be and what you find easier to handle, not about turning security up or down."
            >
              Word Count
            </InfomodeWrapper>
          </Label>
          <div className="flex gap-2">
            <InfomodeWrapper
              infoId="create-wallet-step1-twelve-words"
              infoTitle="12-word backup"
              infoText="Twelve words are quicker to write down and type if you restore later. They still represent an enormous amount of randomness, so they are considered very secure when created by the wallet. The tradeoff is simply length: shorter backup, slightly fewer combinations than 24 words (both are far beyond guessable)."
              className="min-w-0 flex-1"
            >
              <Button
                variant={wordCount === 12 ? 'default' : 'outline'}
                onClick={() => setWordCount(12)}
                className="w-full"
              >
                12 Words
              </Button>
            </InfomodeWrapper>
            <InfomodeWrapper
              infoId="create-wallet-step1-twenty-four-words"
              infoTitle="24-word backup"
              infoText="Twenty-four words take more time to copy but give a larger mathematical space. Some people prefer that extra peace of mind. It is not automatically “twice as safe” as 12 words—both are secure; this is mainly about how much you are comfortable writing and storing."
              className="min-w-0 flex-1"
            >
              <Button
                variant={wordCount === 24 ? 'default' : 'outline'}
                onClick={() => setWordCount(24)}
                className="w-full"
              >
                24 Words
              </Button>
            </InfomodeWrapper>
          </div>
        </div>

        {loading ? (
          <LoadingSpinner text="Generating wallet..." />
        ) : (
          <>
            <Button
              onClick={onSubmit}
              className="w-full"
              size="lg"
            >
              <RefreshCw className="mr-2 h-4 w-4" />
              Generate & Continue
            </Button>
            <DesignDestructiveButton
              type="button"
              className="w-full"
              onClick={onOpenSkipBackupWarning}
            >
              Generate but skip backup
            </DesignDestructiveButton>
          </>
        )}
      </CardContent>
    </Card>
  )
}

function StepBackup({
  words,
  onContinue,
}: {
  words: string[]
  onContinue: () => void
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Backup Seed Phrase</CardTitle>
        <DesignCardDescription>
          Write down these words in order. You will need them to recover your
          wallet. Never share them with anyone.
        </DesignCardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <MnemonicGrid words={words} columns={words.length > 12 ? 4 : 3} />
        <div className="design-type-regular rounded-md bg-yellow-50 p-3 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-200">
          Write down these words in order. You will need them to recover your
          wallet.
        </div>
        <Button onClick={onContinue} className="w-full" size="lg">
          I've Written It Down
        </Button>
      </CardContent>
    </Card>
  )
}

function StepVerify({
  verificationIndices,
  verificationWords,
  setVerificationWords,
  isCorrect,
  loading,
  onConfirm,
}: {
  verificationIndices: number[]
  verificationWords: Record<number, string>
  setVerificationWords: (words: Record<number, string>) => void
  isCorrect: boolean
  loading: boolean
  onConfirm: () => void
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Verify Seed Phrase</CardTitle>
        <DesignCardDescription>
          Enter the words at the requested positions to confirm your backup.
        </DesignCardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {verificationIndices.map((idx) => (
          <div key={idx} className="space-y-1">
            <Label>Word #{idx + 1}</Label>
            <Input
              value={verificationWords[idx] || ''}
              onChange={(e) =>
                setVerificationWords({
                  ...verificationWords,
                  [idx]: e.target.value,
                })
              }
              placeholder={`Enter word #${idx + 1}`}
              autoComplete="off"
              disabled={loading}
            />
          </div>
        ))}
        {loading ? (
          <LoadingSpinner text="Saving wallet..." />
        ) : (
          <Button
            onClick={onConfirm}
            className="w-full"
            size="lg"
            disabled={!isCorrect}
          >
            Confirm & Finish
          </Button>
        )}
      </CardContent>
    </Card>
  )
}
