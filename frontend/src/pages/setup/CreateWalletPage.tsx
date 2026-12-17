import { useState, useMemo, useCallback, type ReactNode } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useMutation } from '@tanstack/react-query'
import { DialogDescription } from '@/components/ui/dialog'
import { DesignBadge } from '@/components/design/DesignBadge'
import { DesignBanner } from '@/components/design/DesignBanner'
import { DesignButton } from '@/components/design/DesignButton'
import {
  DesignCard,
  DesignCardContent,
  DesignCardDescription,
  DesignCardHeader,
  DesignCardTitle,
} from '@/components/design/DesignCard'
import { DesignSwitch, type DesignSwitchOption } from '@/components/design/DesignSwitch'
import { DesignInput } from '@/components/design/DesignInput'
import { designTypeClassName } from '@/components/design/design-type'
import { DesignModal } from '@/components/design/DesignModal'
import { DesignNavStepper } from '@/components/design/DesignNavStepper'
import { DesignStepIndicator } from '@/components/design/DesignStepIndicator'
import type { ProgressStepLink } from '@/components/design/stepper-shared'
import { InfomodeWrapper } from '@/components/infomode/InfomodeWrapper'
import { LoadingSpinner } from '@/components/LoadingSpinner'
import { EnterAppPasswordModal } from '@/components/EnterAppPasswordModal'
import { SetupCardActions } from '@/components/setup/SetupCardActions'
import { SetupFlowHeading } from '@/components/setup/SetupFlowHeading'
import { SetupNewWalletGate } from '@/components/setup/SetupNewWalletGate'
import {
  GUIDE_STEP_NAV_TOGGLE_SPACER_CLASS_NAME,
  GuideStepNavChrome,
} from '@/pages/guides/GuideStepNavChrome'
import { useGuideStepNavChrome } from '@/pages/guides/useGuideStepNavChrome'
import { useCryptoStore } from '@/stores/cryptoStore'
import { newWalletPersistFieldsFromEncryptResult } from '@/lib/wallet/new-wallet'
import { isWalletSecretsSessionActive } from '@/lib/wallet/wallet-secrets-session'
import { cn } from '@/lib/shared/utils'
import {
  completeNewWalletSetup,
  toastNewWalletFlowError,
  usePersistAndActivateNewWallet,
  usePrepareNewWalletEncryption,
} from '@/pages/setup/use-new-wallet-setup'

type Step = 1 | 2 | 3

const CREATE_WALLET_STEP_COUNT = 3

/** Number of random word positions asked during seed verification (step 3). */
const SEED_VERIFICATION_WORD_COUNT = 3

const BACKUP_RISK_TITLE =
  'Write down these words in order. You will need them to recover your wallet.'

type SeedPhraseWordCount = '12' | '24'

const SEED_PHRASE_WORD_COUNT_OPTIONS: readonly DesignSwitchOption<SeedPhraseWordCount>[] = [
  { value: '12', label: '12 Words' },
  { value: '24', label: '24 Words' },
]

const TWELVE_WORD_BACKUP_INFO =
  'Twelve words are quicker to write down and type if you restore later. They still represent an enormous amount of randomness, so they are considered very secure when created by the wallet. The tradeoff is simply length: shorter backup, slightly fewer combinations than 24 words (both are far beyond guessable).'

const TWENTY_FOUR_WORD_BACKUP_INFO =
  'Twenty-four words take more time to copy but give a larger mathematical space. Some people prefer that extra peace of mind. It is not automatically “twice as safe” as 12 words—both are secure; this is mainly about how much you are comfortable writing and storing.'

function frameSeedPhraseWordCountOption(
  option: DesignSwitchOption<SeedPhraseWordCount>,
  optionButton: ReactNode,
) {
  const twelveWords = option.value === '12'
  return (
    <InfomodeWrapper
      infoId={twelveWords ? 'create-wallet-step1-twelve-words' : 'create-wallet-step1-twenty-four-words'}
      infoTitle={twelveWords ? '12-word backup' : '24-word backup'}
      infoText={twelveWords ? TWELVE_WORD_BACKUP_INFO : TWENTY_FOUR_WORD_BACKUP_INFO}
      className="w-full"
    >
      {optionButton}
    </InfomodeWrapper>
  )
}

function seedPhraseWordCountValue(wordCount: 12 | 24): SeedPhraseWordCount {
  return wordCount === 12 ? '12' : '24'
}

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
  const { hidden, navRef, toggleHidden, mainPaddingClassName } = useGuideStepNavChrome()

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
  const [skipWarningMode, setSkipWarningMode] = useState<'quickCreate' | 'skipLater'>('quickCreate')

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

  const skipBackupLaterMutation = useMutation({
    mutationFn: async () => {
      if (!pendingCreate) throw new Error('No pending create')
      setMnemonicForBackup('')
      await persistNewWallet({
        ...pendingCreate,
        markNoMnemonicBackup: true,
      })
      setPendingCreate(null)
    },
    onSuccess: () => {
      setSkipBackupWarningOpen(false)
      completeNewWalletSetup(navigate, 'Wallet created successfully!')
    },
    onError: (err) => {
      toastNewWalletFlowError(err, 'Failed to save wallet')
    },
  })

  function openSkipBackupWarning(mode: 'quickCreate' | 'skipLater') {
    setSkipWarningMode(mode)
    setSkipBackupWarningOpen(true)
  }

  function confirmSkipBackupWarning() {
    if (skipWarningMode === 'skipLater') {
      skipBackupLaterMutation.mutate()
      return
    }
    void requestAppPasswordForCreate('quickCreate')
  }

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

  const setupNavigationBusy =
    createWalletMutation.isPending ||
    quickCreateWalletMutation.isPending ||
    finishCreateMutation.isPending ||
    skipBackupLaterMutation.isPending

  const goToCreateWalletStep = useCallback(
    (targetStep: number) => {
      if (setupNavigationBusy || targetStep === step) return
      if (pendingCreate == null) {
        if (targetStep > step) {
          void requestAppPasswordForCreate('generate')
        }
        return
      }
      if (step === 1 && targetStep > 2) {
        setStep(2)
        return
      }
      if (targetStep >= 1 && targetStep <= CREATE_WALLET_STEP_COUNT) {
        setStep(targetStep as Step)
      }
    },
    [pendingCreate, requestAppPasswordForCreate, setupNavigationBusy, step],
  )

  function renderCreateWalletStepControl({ step: targetStep, label, icon }: ProgressStepLink) {
    return (
      <button
        type="button"
        aria-label={label}
        disabled={setupNavigationBusy}
        onClick={() => goToCreateWalletStep(targetStep)}
      >
        {icon}
      </button>
    )
  }

  return (
    <SetupNewWalletGate>
      <div className={cn('space-y-4', mainPaddingClassName)}>
        <header className="flex flex-col items-center gap-3">
          <SetupFlowHeading title="Create Wallet" />
          <DesignStepIndicator currentStep={step} totalSteps={CREATE_WALLET_STEP_COUNT} />
        </header>

        {step === 1 && (
          <StepWordCountGenerate
            wordCount={wordCount}
            setWordCount={setWordCount}
            loading={createWalletMutation.isPending || quickCreateWalletMutation.isPending}
            onGenerateAndShowWords={() => goToCreateWalletStep(2)}
            onOpenSkipBackupWarning={() => openSkipBackupWarning('quickCreate')}
          />
        )}

        {step === 2 && (
          <StepBackup
            words={words}
            skipping={skipBackupLaterMutation.isPending}
            onContinue={() => setStep(3)}
            onSkip={() => openSkipBackupWarning('skipLater')}
          />
        )}

        <QuickStartWithoutBackupModal
          open={skipBackupWarningOpen}
          onOpenChange={setSkipBackupWarningOpen}
          confirming={quickCreateWalletMutation.isPending || skipBackupLaterMutation.isPending}
          onConfirm={confirmSkipBackupWarning}
        />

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
      <GuideStepNavChrome hidden={hidden} navRef={navRef} onToggle={toggleHidden}>
        <DesignNavStepper
          currentStep={step}
          totalSteps={CREATE_WALLET_STEP_COUNT}
          renderStepLink={renderCreateWalletStepControl}
          center={<div className={GUIDE_STEP_NAV_TOGGLE_SPACER_CLASS_NAME} aria-hidden />}
        />
      </GuideStepNavChrome>
    </SetupNewWalletGate>
  )
}

function QuickStartWithoutBackupModal({
  open,
  onOpenChange,
  confirming,
  onConfirm,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  confirming: boolean
  onConfirm: () => void
}) {
  return (
    <DesignModal
      isOpen={open}
      onOpenChange={onOpenChange}
      onCancel={() => {}}
      title="Quick start without viewing backup"
      footer={(requestClose) => (
        <>
          <DesignButton type="button" appearance="secondary" onClick={requestClose}>
            Abort
          </DesignButton>
          <DesignButton type="button" disabled={confirming} onClick={onConfirm}>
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
            by continuing to the next step instead.
          </p>
          <p className="design-type-emphasis text-[var(--design-status-error-foreground)]">
            If you skip writing down your seed phrase, permanent loss of funds is highly likely
            if you lose this device, damage your data, or forget your Bitcoin Codex app password —
            treat total loss as the expected outcome.
          </p>
        </div>
      </DialogDescription>
    </DesignModal>
  )
}

function StepWordCountGenerate({
  wordCount,
  setWordCount,
  loading,
  onGenerateAndShowWords,
  onOpenSkipBackupWarning,
}: {
  wordCount: 12 | 24
  setWordCount: (wc: 12 | 24) => void
  loading: boolean
  onGenerateAndShowWords: () => void
  onOpenSkipBackupWarning: () => void
}) {
  const seedPhraseInfoTitle = 'Seed phrase'
  const seedPhraseInfoText =
    'A seed phrase is an ordered list of everyday words that encodes your wallet’s master secret. It’s the usual way to make a simple, memorable backup you can write on paper. Bitcoin Codex follows the same industry-standard format (BIP39) that most Bitcoin wallets use, so the same words can typically restore your wallet in another trusted app—not just here.'

  return (
    <DesignCard>
      <DesignCardHeader>
        <DesignCardTitle>Create Wallet</DesignCardTitle>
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
      </DesignCardHeader>
      <DesignCardContent className="gap-4">
        <div className="space-y-2">
          <p>
            <InfomodeWrapper
              as="span"
              infoId="create-wallet-step1-word-count-label"
              infoTitle="Word count"
              infoText="Whether you pick 12 or 24 words barely changes how strong your wallet is—the generator uses enough randomness either way. This choice is mostly about how long you want your written backup to be and what you find easier to handle, not about turning security up or down."
            >
              Word Count
            </InfomodeWrapper>
          </p>
          <DesignSwitch
            aria-label="Word count"
            wrap
            value={seedPhraseWordCountValue(wordCount)}
            onValueChange={(nextWordCount) => setWordCount(nextWordCount === '12' ? 12 : 24)}
            options={SEED_PHRASE_WORD_COUNT_OPTIONS}
            frameOption={frameSeedPhraseWordCountOption}
          />
        </div>

        {loading ? (
          <LoadingSpinner text="Generating wallet..." />
        ) : (
          <SetupCardActions>
            <DesignButton type="button" className="w-full" onClick={onGenerateAndShowWords}>
              Generate and show words
            </DesignButton>
            <DesignButton
              type="button"
              appearance="secondary"
              className="w-full"
              onClick={onOpenSkipBackupWarning}
            >
              Generate but skip backup
            </DesignButton>
          </SetupCardActions>
        )}
      </DesignCardContent>
    </DesignCard>
  )
}

function StepBackup({
  words,
  skipping,
  onContinue,
  onSkip,
}: {
  words: string[]
  skipping: boolean
  onContinue: () => void
  onSkip: () => void
}) {
  return (
    <DesignCard>
      <DesignCardHeader>
        <DesignCardTitle>Backup Seed Phrase</DesignCardTitle>
        <DesignCardDescription>
          Never share these words with anyone.
        </DesignCardDescription>
      </DesignCardHeader>
      <DesignCardContent className="gap-4">
        <div className="flex flex-wrap gap-2">
          {words.map((word, index) => (
            <DesignBadge key={`${index + 1}-${word}`}>
              {index + 1} {word}
            </DesignBadge>
          ))}
        </div>
        <DesignBanner status="risk" title={BACKUP_RISK_TITLE} />
        <SetupCardActions>
          <DesignButton type="button" className="w-full" disabled={skipping} onClick={onContinue}>
            I&apos;ve Written It Down
          </DesignButton>
          <DesignButton
            type="button"
            appearance="secondary"
            className="w-full"
            disabled={skipping}
            onClick={onSkip}
          >
            Skip – let&apos;s do that later
          </DesignButton>
        </SetupCardActions>
      </DesignCardContent>
    </DesignCard>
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
    <DesignCard>
      <DesignCardHeader>
        <DesignCardTitle>Verify Seed Phrase</DesignCardTitle>
        <DesignCardDescription>
          Enter the words at the requested positions to confirm your backup.
        </DesignCardDescription>
      </DesignCardHeader>
      <DesignCardContent className="gap-4">
        {verificationIndices.map((idx) => (
          <div key={idx} className="flex w-full flex-col gap-2">
            <label htmlFor={`verify-word-${idx}`} className={designTypeClassName.regular}>
              Word #{idx + 1}
            </label>
            <DesignInput
              id={`verify-word-${idx}`}
              value={verificationWords[idx] || ''}
              onChange={(event) =>
                setVerificationWords({
                  ...verificationWords,
                  [idx]: event.target.value,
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
          <SetupCardActions>
            <DesignButton type="button" className="w-full" disabled={!isCorrect} onClick={onConfirm}>
              Confirm & Finish
            </DesignButton>
          </SetupCardActions>
        )}
      </DesignCardContent>
    </DesignCard>
  )
}
