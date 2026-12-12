import { useState, useCallback, useRef, useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Eye, EyeOff } from 'lucide-react'
import { useWalletStore } from '@/stores/walletStore'
import { useNearZeroSecurityStore } from '@/stores/nearZeroSecurityStore'
import { getDatabase, ensureSchemaAndDataMigrated } from '@/db/database'
import { useWalletNoMnemonicBackupFlag } from '@/db/hooks'
import { readNearZeroWrappedSessionSecret } from '@/db/near-zero-security'
import { clearWalletNoMnemonicBackupFlag } from '@/db/wallet-no-mnemonic-backup'
import { revealWalletMnemonic } from '@/lib/wallet/reveal-wallet-mnemonic'
import { invalidateWalletRelatedQueriesAndNotifyOtherTabs } from '@/lib/wallet/wallet-query-cache-sync'
import { restoreNearZeroSecretsSessionForOperation } from '@/lib/wallet/restore-near-zero-secrets-session'
import { InfomodeWrapper } from '@/components/infomode/InfomodeWrapper'
import { EnterAppPasswordModal } from '@/components/EnterAppPasswordModal'
import { DesignButton } from '@/components/design/DesignButton'
import { DesignModal } from '@/components/design/DesignModal'
import {
  DesignCard,
  DesignCardContent,
  DesignCardDescription,
  DesignCardHeader,
  DesignCardTitle,
} from '@/components/design/DesignCard'
import { cn } from '@/lib/shared/utils'
import { DialogDescription } from '@/components/ui/dialog'
import { MnemonicGrid } from '@/components/MnemonicGrid'

const SEED_PHRASE_BACKUP_INFO_TEXT_WITH_APP_PASSWORD =
  'This section lets you reveal your recovery words again after typing your Bitcoin Codex app password. Use it only in a private place—anyone who sees the words can control your funds. It is for checking a paper backup or writing the phrase down if you have not already.'

const SEED_PHRASE_BACKUP_INFO_TEXT_NEAR_ZERO =
  'This section lets you reveal your recovery words. In near-zero security mode you are not asked for a Bitcoin Codex app password. Use it only in a private place—anyone who sees the words can control your funds. It is for checking a paper backup or writing the phrase down if you have not already.'

export function SeedPhraseBackup() {
  const queryClient = useQueryClient()
  const activeWalletId = useWalletStore((walletState) => walletState.activeWalletId)
  const nearZeroActive = useNearZeroSecurityStore(
    (nearZeroSecurityState) => nearZeroSecurityState.active,
  )
  const { data: noMnemonicBackupFlag = false } =
    useWalletNoMnemonicBackupFlag(activeWalletId)
  const [showPasswordPrompt, setShowPasswordPrompt] = useState(false)
  const [showMnemonic, setShowMnemonic] = useState(false)
  const [mnemonicWords, setMnemonicWords] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [backupConfirmed, setBackupConfirmed] = useState(false)
  const backupConfirmedRef = useRef(backupConfirmed)
  useEffect(() => {
    backupConfirmedRef.current = backupConfirmed
  }, [backupConfirmed])

  const closeMnemonicDialog = useCallback(
    async (confirmed: boolean) => {
      if (confirmed && activeWalletId) {
        await ensureSchemaAndDataMigrated()
        await clearWalletNoMnemonicBackupFlag(getDatabase(), activeWalletId)
        invalidateWalletRelatedQueriesAndNotifyOtherTabs(queryClient)
      }
      setShowMnemonic(false)
      setMnemonicWords([])
      setBackupConfirmed(false)
    },
    [activeWalletId, queryClient],
  )

  const revealMnemonicWords = useCallback((mnemonic: string) => {
    setMnemonicWords(mnemonic.split(' '))
    setShowPasswordPrompt(false)
    setBackupConfirmed(false)
    setShowMnemonic(true)
  }, [])

  const withSeedPhraseLoad = useCallback(
    async (load: (walletId: number) => Promise<void>, fallbackError: string) => {
      if (!activeWalletId) return
      try {
        setLoading(true)
        setError(null)
        await ensureSchemaAndDataMigrated()
        await load(activeWalletId)
      } catch {
        setError(fallbackError)
      } finally {
        setLoading(false)
      }
    },
    [activeWalletId],
  )

  const handleShowSeedPhraseClick = useCallback(async () => {
    await withSeedPhraseLoad(async (walletId) => {
      const walletDb = getDatabase()
      const nearZeroReady = await restoreNearZeroSecretsSessionForOperation()
      const wrappedNearZeroSecret = nearZeroReady
        ? await readNearZeroWrappedSessionSecret(walletDb)
        : null
      if (wrappedNearZeroSecret != null) {
        const mnemonic = await revealWalletMnemonic({ walletDb, walletId, wrappedNearZeroSecret })
        revealMnemonicWords(mnemonic)
        return
      }
      setShowPasswordPrompt(true)
    }, 'Could not load seed phrase')
  }, [revealMnemonicWords, withSeedPhraseLoad])

  const handleShowSeedPhrase = useCallback(async (password: string) => {
    await withSeedPhraseLoad(async (walletId) => {
      const mnemonic = await revealWalletMnemonic({
        walletDb: getDatabase(),
        walletId,
        password,
      })
      revealMnemonicWords(mnemonic)
    }, 'Wrong password')
  }, [revealMnemonicWords, withSeedPhraseLoad])

  if (!activeWalletId) return null

  return (
    <>
      <InfomodeWrapper
        infoId="management-seed-phrase-backup-card"
        infoTitle="Seed phrase backup"
        infoText={
          nearZeroActive
            ? SEED_PHRASE_BACKUP_INFO_TEXT_NEAR_ZERO
            : SEED_PHRASE_BACKUP_INFO_TEXT_WITH_APP_PASSWORD
        }
        className="rounded-xl"
      >
        <DesignCard
          className={cn(
            noMnemonicBackupFlag &&
              'border-2 border-[var(--design-status-error-foreground)] shadow-sm ring-1 ring-[color-mix(in_srgb,var(--design-status-error-foreground)_20%,transparent)]',
          )}
        >
          <DesignCardHeader>
            <DesignCardTitle className="flex items-center gap-2">
              <Eye className="h-5 w-5" />
              Seed Phrase Backup
            </DesignCardTitle>
            {noMnemonicBackupFlag && (
              <p className="design-type-emphasis text-[var(--design-status-error-foreground)]">
                No backup of the seed phrase has been recorded for this wallet.
                Use “Show Seed Phrase” in a private place, write the words down,
                and store them safely.
              </p>
            )}
            <DesignCardDescription>
              {nearZeroActive
                ? 'View your seed phrase to back up your wallet.'
                : 'View your seed phrase to back up your wallet. You will need to confirm your Bitcoin Codex app password.'}
            </DesignCardDescription>
          </DesignCardHeader>
          <DesignCardContent className="space-y-3">
            <DesignButton
              appearance="secondary"
              onClick={() => {
                void handleShowSeedPhraseClick()
              }}
              disabled={loading}
            >
              {loading ? 'Decrypting...' : 'Show Seed Phrase'}
            </DesignButton>
            {error && !showPasswordPrompt ? (
              <p className="design-type-regular text-[var(--design-status-error-foreground)]">{error}</p>
            ) : null}
          </DesignCardContent>
        </DesignCard>
      </InfomodeWrapper>

      <EnterAppPasswordModal
        open={showPasswordPrompt}
        onOpenChange={(open) => {
          setShowPasswordPrompt(open)
          if (!open) setError(null)
        }}
        onCancel={() => setShowPasswordPrompt(false)}
        onConfirm={(password) => {
          void handleShowSeedPhrase(password)
        }}
        isBusy={loading}
        error={error}
        title="Enter Bitcoin Codex app password"
        description="Enter your Bitcoin Codex app password to view your seed phrase."
        submitLabel="Confirm"
        loadingText="Decrypting..."
      />

      <DesignModal
        isOpen={showMnemonic}
        onOpenChange={() => {}}
        onCancel={() => {
          void closeMnemonicDialog(backupConfirmedRef.current)
        }}
        title={
          <>
            <EyeOff className="mt-0.5 h-5 w-5 shrink-0" />
            <span className="min-w-0">Your Seed Phrase</span>
          </>
        }
        optIn={{
          id: 'seed-backup-confirmed',
          label: 'I have actually made a backup of this seed phrase',
          checked: backupConfirmed,
          onChange: setBackupConfirmed,
        }}
        footer={(requestClose) => (
          <DesignButton appearance="secondary" onClick={requestClose}>
            Close
          </DesignButton>
        )}
      >
        <>
          <DialogDescription>
            Never share these words. Anyone with them can access your funds.
          </DialogDescription>
          <MnemonicGrid
            words={mnemonicWords}
            columns={mnemonicWords.length > 12 ? 4 : 3}
          />
          <div className="design-type-regular rounded-md bg-red-50 p-3 text-red-800 dark:bg-red-900/30 dark:text-red-200">
            Never share these words with anyone. Anyone who has them can steal
            your funds.
          </div>
        </>
      </DesignModal>
    </>
  )
}
