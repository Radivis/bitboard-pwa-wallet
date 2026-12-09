import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useDeleteWallet, useWallet, useWalletNoMnemonicBackupFlag, useWallets } from '@/db/hooks'
import { finalizeWalletDeletion } from '@/lib/wallet/wallet-delete-finalize'
import { sumMainnetOnChainSatsForWallet } from '@/lib/esplora/mainnet-onchain-balance-probe'
import { userFacingErrorMessage } from '@/lib/shared/utils'
import { useWalletStore } from '@/stores/walletStore'
import { walletIsUnlockedOrSyncing } from '@/lib/wallet/wallet-unlocked-status'
import { InfomodeWrapper } from '@/components/infomode/InfomodeWrapper'
import { DesignModal } from '@/components/design/DesignModal'
import { DesignButton } from '@/components/design/DesignButton'
import { DesignDestructiveButton } from '@/components/design/DesignDestructiveButton'
import { DialogDescription } from '@/components/ui/dialog'
import { DesignCardDescription } from '@/components/design/DesignCard'


export type DeleteWalletSectionProps = {
  /**
   * When true (e.g. from `/wallet/management?openDelete=true` after choosing delete on the
   * wallet list), opens the first confirmation once the wallet is unlocked.
   */
  autoOpenFirstDialog?: boolean
  /** Clear the route search flag so refresh does not reopen the dialog. */
  onAutoOpenConsumed?: () => void
}

export function DeleteWalletSection({
  autoOpenFirstDialog = false,
  onAutoOpenConsumed,
}: DeleteWalletSectionProps) {
  const navigate = useNavigate()
  const activeWalletId = useWalletStore((walletState) => walletState.activeWalletId)
  const walletStatus = useWalletStore((walletState) => walletState.walletStatus)
  const { data: walletRow } = useWallet(activeWalletId)
  const { data: wallets = [] } = useWallets()
  const { data: noMnemonicBackupFlag = false } = useWalletNoMnemonicBackupFlag(activeWalletId)
  const deleteWalletMutation = useDeleteWallet()

  const [firstDialogOpen, setFirstDialogOpen] = useState(false)
  const [mainnetWarnOpen, setMainnetWarnOpen] = useState(false)
  const [mainnetBlockedOpen, setMainnetBlockedOpen] = useState(false)
  const [probingMainnet, setProbingMainnet] = useState(false)

  const walletName = walletRow?.name?.trim() || 'this wallet'
  const canAttemptDelete = walletIsUnlockedOrSyncing(walletStatus)

  useEffect(() => {
    if (
      autoOpenFirstDialog &&
      activeWalletId != null &&
      walletIsUnlockedOrSyncing(walletStatus)
    ) {
      setFirstDialogOpen(true)
      onAutoOpenConsumed?.()
    }
  }, [
    autoOpenFirstDialog,
    activeWalletId,
    walletStatus,
    onAutoOpenConsumed,
  ])

  const closeAll = useCallback(() => {
    setFirstDialogOpen(false)
    setMainnetWarnOpen(false)
    setMainnetBlockedOpen(false)
  }, [])

  const performDelete = useCallback(async () => {
    if (activeWalletId == null) return

    const deletedWalletId = activeWalletId
    /** This UI only deletes the wallet that is currently active. */
    const activeWalletIsBeingDeleted = true
    const nextActiveWalletId =
      wallets.find((w) => w.walletId !== deletedWalletId)?.walletId ?? null

    try {
      await deleteWalletMutation.mutateAsync(deletedWalletId)
      await finalizeWalletDeletion({
        deletedWalletId,
        wasActiveWallet: activeWalletIsBeingDeleted,
        nextActiveWalletId,
      })
      toast.success('Wallet deleted')
      closeAll()
      if (activeWalletIsBeingDeleted) {
        if (nextActiveWalletId === null) {
          navigate({ to: '/wallet/setup' })
        } else {
          navigate({ to: '/wallet' })
        }
      }
    } catch (err) {
      toast.error(`Could not delete wallet: ${userFacingErrorMessage(err)}`)
    }
  }, [
    activeWalletId,
    wallets,
    deleteWalletMutation,
    closeAll,
    navigate,
  ])

  const onFirstDialogConfirm = useCallback(async () => {
    if (activeWalletId == null || !walletIsUnlockedOrSyncing(walletStatus)) {
      toast.error('Unlock your wallet to delete it.')
      return
    }
    setFirstDialogOpen(false)
    setProbingMainnet(true)
    try {
      const total = await sumMainnetOnChainSatsForWallet({
        walletId: activeWalletId,
      })
      if (total > 0 && noMnemonicBackupFlag) {
        setMainnetBlockedOpen(true)
      } else if (total > 0) {
        setMainnetWarnOpen(true)
      } else {
        await performDelete()
      }
    } catch (err) {
      toast.error(
        `Could not check mainnet balance: ${userFacingErrorMessage(err)}`,
      )
      setFirstDialogOpen(true)
    } finally {
      setProbingMainnet(false)
    }
  }, [
    activeWalletId,
    walletStatus,
    noMnemonicBackupFlag,
    performDelete,
    setFirstDialogOpen,
    setProbingMainnet,
  ])

  if (activeWalletId == null) return null

  return (
    <>
      <div className="border-t border-border pt-6">
        <InfomodeWrapper
          infoId="wallet-delete-wallet"
          infoTitle="Delete wallet"
          infoText="Removes this wallet’s name, encrypted data, and settings from this device only. It does not remove coins from the Bitcoin network—you can still recover funds with your seed phrase in another wallet unless you delete without a backup."
        >
          <div className="space-y-2">
            <p className="design-type-emphasis text-destructive">Danger zone</p>
            <DesignCardDescription>
              Permanently remove this wallet from Bitcoin Codex on this device.
            </DesignCardDescription>
            <DesignDestructiveButton
              type="button"
              disabled={!canAttemptDelete || probingMainnet || deleteWalletMutation.isPending}
              onClick={() => setFirstDialogOpen(true)}
              icon={<Trash2 />}
            >
              Delete wallet
            </DesignDestructiveButton>
            {!canAttemptDelete && (
              <DesignCardDescription>
                Unlock your wallet to delete it.
              </DesignCardDescription>
            )}
          </div>
        </InfomodeWrapper>
      </div>

      <DesignModal
        isOpen={firstDialogOpen}
        onOpenChange={setFirstDialogOpen}
        onCancel={() => {}}
        title={`Delete ${walletName}?`}
        isCloseButtonHidden={probingMainnet}
        footer={(requestClose) => (
          <>
            <DesignButton
              type="button"
              appearance="secondary"
              disabled={probingMainnet}
              onClick={requestClose}
            >
              Cancel
            </DesignButton>
            <DesignDestructiveButton
              type="button"
              disabled={probingMainnet || deleteWalletMutation.isPending}
              onClick={() => void onFirstDialogConfirm()}
            >
              {probingMainnet ? 'Checking…' : 'Continue'}
            </DesignDestructiveButton>
          </>
        )}
      >
        <DialogDescription>
          This removes the wallet from Bitcoin Codex on this device. You cannot undo this. If you might
          need this wallet again, confirm you have your recovery phrase saved somewhere safe before
          continuing.
        </DialogDescription>
      </DesignModal>

      <DesignModal
        isOpen={mainnetWarnOpen}
        onOpenChange={setMainnetWarnOpen}
        onCancel={() => {}}
        title="Mainnet bitcoin may be at risk"
        footer={(requestClose) => (
          <>
            <DesignButton type="button" appearance="secondary" onClick={requestClose}>
              Cancel
            </DesignButton>
            <DesignDestructiveButton
              type="button"
              disabled={deleteWalletMutation.isPending}
              onClick={() => void performDelete().then(() => setMainnetWarnOpen(false))}
            >
              I have a backup — delete wallet
            </DesignDestructiveButton>
          </>
        )}
      >
        <DialogDescription asChild>
          <DesignCardDescription className="space-y-3">
            <p>
              This wallet has a non-zero <strong className="text-foreground">mainnet</strong>{' '}
              on-chain balance (Lightning / NWC balances are not counted here). Your recovery phrase
              is the only way to move those coins again if you remove this wallet from Bitcoin Codex.
            </p>
            <p>
              If you delete this wallet without a complete, correct backup of your seed phrase, you
              can <strong className="text-destructive">permanently lose access</strong> to your
              bitcoin. There is no way for Bitcoin Codex or anyone else to recover it for you.
            </p>
          </DesignCardDescription>
        </DialogDescription>
      </DesignModal>

      <DesignModal
        isOpen={mainnetBlockedOpen}
        onOpenChange={setMainnetBlockedOpen}
        onCancel={() => {}}
        title="Cannot delete this wallet"
        footer={(requestClose) => (
          <DesignButton type="button" onClick={requestClose}>
            Understood
          </DesignButton>
        )}
      >
        <DialogDescription asChild>
          <DesignCardDescription className="space-y-3">
            <p>
              This wallet has a non-zero <strong className="text-foreground">mainnet</strong>{' '}
              on-chain balance. Deleting it now would be extremely dangerous because Bitcoin Codex has no
              record that you have backed up your recovery phrase.
            </p>
            <p>
              Without that phrase,{' '}
              <strong className="text-destructive">
                deleting the wallet will permanently destroy your ability to spend or recover those
                coins
              </strong>
              .
            </p>
            <p className="design-type-emphasis text-foreground">
              Deletion cannot proceed while the &quot;no mnemonic backup&quot; flag is set for this
              wallet and mainnet funds are present. Use Seed Phrase Backup in Management to record
              your recovery phrase first; then you can delete the wallet if you still want to.
            </p>
          </DesignCardDescription>
        </DialogDescription>
      </DesignModal>
    </>
  )
}
