import { useCallback, useState } from 'react'
import { Trash2, TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import {
  getDatabase,
  ensureSchemaAndDataMigrated,
  isWalletDatabaseTeardownBlockedError,
} from '@/db/database'
import { useWallets } from '@/db/hooks'
import { anyWalletHasNoMnemonicBackupFlag } from '@/db/wallet-no-mnemonic-backup'
import { BitcoinSatUnit } from '@/components/icons/BitcoinSatUnit'
import { formatBTC, formatSats } from '@/lib/wallet/bitcoin-utils'
import {
  type MainnetPositiveWalletRow,
  listWalletsWithPositiveMainnetOnChainBalance,
} from '@/lib/esplora/mainnet-onchain-balance-probe'
import { wipeAllAppDataOpfsAndReload } from '@/db/opfs/wipe-all-app-data-opfs-and-reload'
import { useWalletStore } from '@/stores/walletStore'
import { walletIsUnlockedOrSyncing } from '@/lib/wallet/wallet-unlocked-status'
import { DesignButton } from '@/components/design/DesignButton'
import { DesignDestructiveButton } from '@/components/design/DesignDestructiveButton'
import { DesignModal } from '@/components/design/DesignModal'
import {
  DesignCard,
  DesignCardContent,
  DesignCardDescription,
  DesignCardHeader,
  DesignCardTitle,
} from '@/components/design/DesignCard'
import { DialogDescription } from '@/components/ui/dialog'
import { cn, userFacingErrorMessage } from '@/lib/shared/utils'

export function CompleteDataWipeCard() {
  const walletStatus = useWalletStore((walletState) => walletState.walletStatus)
  const { data: wallets = [] } = useWallets()

  const [riskModalOpen, setRiskModalOpen] = useState(false)
  const [riskUnderstood, setRiskUnderstood] = useState(false)
  const [probing, setProbing] = useState(false)
  const [mainnetModalOpen, setMainnetModalOpen] = useState(false)
  const [mainnetRows, setMainnetRows] = useState<MainnetPositiveWalletRow[]>([])
  const [unverifiableModalOpen, setUnverifiableModalOpen] = useState(false)
  const [unverifiableWalletNames, setUnverifiableWalletNames] = useState<string[]>([])
  const [noBackupModalOpen, setNoBackupModalOpen] = useState(false)
  const [wipeBusy, setWipeBusy] = useState(false)

  const hasWallets = wallets.length > 0
  const canStartFlow = !hasWallets || walletIsUnlockedOrSyncing(walletStatus)

  const resetRiskModalForm = useCallback(() => {
    setRiskUnderstood(false)
  }, [])

  const runFactoryResetWipeFromCard = useCallback(async (logContext: string) => {
    try {
      setWipeBusy(true)
      await wipeAllAppDataOpfsAndReload()
    } catch (err) {
      console.error(`[CompleteDataWipeCard] wipeAllAppDataOpfsAndReload failed (${logContext})`, err)
      toast.error(userFacingErrorMessage(err))
      setWipeBusy(false)
    }
  }, [])

  const advanceToNoBackupOrWipe = useCallback(async () => {
    try {
      await ensureSchemaAndDataMigrated()
      if (await anyWalletHasNoMnemonicBackupFlag(getDatabase())) {
        setNoBackupModalOpen(true)
        return
      }
    } catch (err) {
      const skipBackupCheckBecauseTeardownBlocked = isWalletDatabaseTeardownBlockedError(err)
      if (!skipBackupCheckBecauseTeardownBlocked) {
        toast.error(userFacingErrorMessage(err))
        return
      }
    }
    await runFactoryResetWipeFromCard('advanceToNoBackupOrWipe')
  }, [runFactoryResetWipeFromCard])

  const onRiskModalContinue = useCallback(async () => {
    if (!riskUnderstood) return
    setRiskModalOpen(false)
    resetRiskModalForm()

    if (!hasWallets) {
      await advanceToNoBackupOrWipe()
      return
    }

    if (!walletIsUnlockedOrSyncing(walletStatus)) {
      toast.error('Unlock your wallet to continue.')
      return
    }

    setProbing(true)
    try {
      const probeSummary = await listWalletsWithPositiveMainnetOnChainBalance({
        wallets: wallets.map((walletRow) => ({
          walletId: walletRow.walletId,
          name: walletRow.name,
        })),
      })
      if (probeSummary.unverifiableWalletNames.length > 0) {
        setUnverifiableWalletNames(probeSummary.unverifiableWalletNames)
        setMainnetRows(probeSummary.positiveBalanceRows)
        setUnverifiableModalOpen(true)
        return
      }
      if (probeSummary.positiveBalanceRows.length > 0) {
        setMainnetRows(probeSummary.positiveBalanceRows)
        setMainnetModalOpen(true)
      } else {
        await advanceToNoBackupOrWipe()
      }
    } catch (err) {
      console.error('[CompleteDataWipeCard] mainnet balance probe failed', err)
      toast.error(
        `Could not check mainnet balance: ${userFacingErrorMessage(err)}`,
      )
      setRiskModalOpen(true)
    } finally {
      setProbing(false)
    }
  }, [
    riskUnderstood,
    resetRiskModalForm,
    hasWallets,
    walletStatus,
    wallets,
    advanceToNoBackupOrWipe,
  ])

  const onMainnetModalContinue = useCallback(async () => {
    setMainnetModalOpen(false)
    await advanceToNoBackupOrWipe()
  }, [advanceToNoBackupOrWipe])

  const onUnverifiableModalContinue = useCallback(async () => {
    setUnverifiableModalOpen(false)
    if (mainnetRows.length > 0) {
      setMainnetModalOpen(true)
      return
    }
    await advanceToNoBackupOrWipe()
  }, [advanceToNoBackupOrWipe, mainnetRows.length])

  const onNoBackupProceedAnyway = useCallback(async () => {
    setNoBackupModalOpen(false)
    await runFactoryResetWipeFromCard('onNoBackupProceedAnyway')
  }, [runFactoryResetWipeFromCard])

  return (
    <>
      <DesignCard
        data-testid="complete-data-wipe-card"
        className="border-2 border-destructive shadow-sm ring-1 ring-destructive/20"
      >
        <DesignCardHeader>
          <DesignCardTitle>
            <TriangleAlert className="h-5 w-5" aria-hidden />
            Danger zone
          </DesignCardTitle>
          <DesignCardDescription>
            Permanently remove all local Bitcoin Codex data on this device: the wallet database and the
            lab database (both stored as SQLite in your browser). This cannot be undone. You will
            need your seed phrase or a signed wallet backup to recover funds; Lightning connection
            details and other app data stored locally will be lost.
          </DesignCardDescription>
        </DesignCardHeader>
        <DesignCardContent className="gap-3">
          <DesignDestructiveButton
            type="button"
            disabled={!canStartFlow || probing || wipeBusy}
            onClick={() => {
              resetRiskModalForm()
              setRiskModalOpen(true)
            }}
            icon={<Trash2 aria-hidden />}
          >
            Delete all app data
          </DesignDestructiveButton>
          {hasWallets && !canStartFlow && (
            <DesignCardDescription>
              Unlock your wallet to run preflight checks before wiping.
            </DesignCardDescription>
          )}
        </DesignCardContent>
      </DesignCard>

      <DesignModal
        isOpen={riskModalOpen}
        onOpenChange={(open) => {
          setRiskModalOpen(open)
          if (!open) resetRiskModalForm()
        }}
        onCancel={() => {}}
        title="Delete all local app data?"
        isCloseButtonHidden={probing}
        optIn={{
          id: 'complete-wipe-risk-understood',
          label: 'I understand this cannot be undone',
          checked: riskUnderstood,
          onChange: setRiskUnderstood,
          disabled: probing,
        }}
        footer={(requestClose) => (
          <>
            <DesignButton type="button" appearance="secondary" disabled={probing} onClick={requestClose}>
              Cancel
            </DesignButton>
            <DesignDestructiveButton
              type="button"
              disabled={probing || !riskUnderstood}
              onClick={() => void onRiskModalContinue()}
            >
              {probing ? 'Checking…' : 'Continue'}
            </DesignDestructiveButton>
          </>
        )}
      >
        <DialogDescription asChild>
          <DesignCardDescription className="space-y-4">
            <p>
              This will erase <strong className="text-foreground">everything</strong> Bitcoin Codex keeps
              on this device in its databases—including all wallets, encrypted secrets, settings
              stored with them, and lab simulator state.
            </p>
            <p>
              You will <strong className="text-destructive">lose access to your bitcoin</strong> on
              this device unless you have a correct seed phrase backup or a signed wallet export.
              If you are unsure, cancel and back up first.
            </p>
          </DesignCardDescription>
        </DialogDescription>
      </DesignModal>

      <DesignModal
        isOpen={mainnetModalOpen}
        onOpenChange={setMainnetModalOpen}
        onCancel={() => {}}
        title="Mainnet bitcoin may be at risk"
        footer={(requestClose) => (
          <>
            <DesignButton type="button" appearance="secondary" onClick={requestClose}>
              Cancel
            </DesignButton>
            <DesignDestructiveButton
              type="button"
              disabled={wipeBusy}
              onClick={() => void onMainnetModalContinue()}
            >
              I have verified my seed phrase backups
            </DesignDestructiveButton>
          </>
        )}
      >
        <DialogDescription asChild>
          <DesignCardDescription className="space-y-3">
            <p>
              The following wallets have a non-zero{' '}
              <strong className="text-foreground">mainnet</strong> on-chain balance (Lightning / NWC
              balances are not counted here). Your recovery phrase for each is the only way to move
              those coins again after this device is wiped.
            </p>
            <ul className="list-disc space-y-1 pl-5">
              {mainnetRows.map((row) => (
                <li key={row.walletId}>
                  <span className="text-foreground">{row.name}</span>
                  {' — '}
                  <span className="design-type-addresses tabular-nums">
                    {formatSats(row.totalSats)}<BitcoinSatUnit
                      indicator={null}
                      className="ml-[0.5ch]"
                    />{' '}
                    (
                    {formatBTC(row.totalSats)} BTC)
                  </span>
                </li>
              ))}
            </ul>
            <p>
              Confirm that backups of the corresponding seed phrases exist and are ready to use
              before you wipe this device.
            </p>
          </DesignCardDescription>
        </DialogDescription>
      </DesignModal>

      <DesignModal
        isOpen={unverifiableModalOpen}
        onOpenChange={setUnverifiableModalOpen}
        onCancel={() => {}}
        title="Some mainnet balances could not be verified"
        footer={(requestClose) => (
          <>
            <DesignButton type="button" appearance="secondary" onClick={requestClose}>
              Cancel
            </DesignButton>
            <DesignDestructiveButton
              type="button"
              disabled={wipeBusy}
              onClick={() => void onUnverifiableModalContinue()}
            >
              Continue anyway
            </DesignDestructiveButton>
          </>
        )}
      >
        <DialogDescription asChild>
          <DesignCardDescription className="space-y-3">
            <p>
              Bitcoin Codex could not read a trustworthy mainnet on-chain balance for the wallets below
              (often due to corrupted or mismatched local wallet data). Lightning / NWC balances are
              not checked here.
            </p>
            <ul className="list-disc space-y-1 pl-5">
              {unverifiableWalletNames.map((walletName) => (
                <li key={walletName}>
                  <span className="text-foreground">{walletName}</span>
                </li>
              ))}
            </ul>
            <p>
              If any of these wallets may hold mainnet bitcoin, confirm your seed phrase backups
              before wiping. You can still continue if you accept that risk.
            </p>
          </DesignCardDescription>
        </DialogDescription>
      </DesignModal>

      <DesignModal
        isOpen={noBackupModalOpen}
        onOpenChange={setNoBackupModalOpen}
        onCancel={() => {}}
        title="Seed phrase backup strongly recommended"
        footer={(requestClose) => (
          <>
            <DesignButton type="button" onClick={requestClose}>
              Back up seed phrases first
            </DesignButton>
            <DesignDestructiveButton
              type="button"
              className={cn('whitespace-normal text-left')}
              disabled={wipeBusy}
              onClick={() => void onNoBackupProceedAnyway()}
            >
              I am aware of that serious risk, but need my data be wiped anyway
            </DesignDestructiveButton>
          </>
        )}
      >
        <DialogDescription asChild>
          <DesignCardDescription className="space-y-3">
            <p>
              At least one wallet still has{' '}
              <strong className="text-foreground">no recorded seed phrase backup</strong> in
              Bitcoin Codex (Management → Seed Phrase Backup). If you wipe now without a real backup, you
              are likely to <strong className="text-destructive">lose your funds permanently</strong>
              .
            </p>
            <p>
              We strongly recommend opening Wallet → Management and backing up every seed phrase
              before continuing.
            </p>
          </DesignCardDescription>
        </DialogDescription>
      </DesignModal>
    </>
  )
}
