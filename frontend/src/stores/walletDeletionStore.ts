import { toast } from 'sonner'
import { create } from 'zustand'
import { ensureSchemaAndDataMigrated, getDatabase } from '@/db/database'
import { deleteActiveWalletRecord } from '@/db/hooks'
import { appQueryClient } from '@/lib/shared/app-query-client'
import { userFacingErrorMessage } from '@/lib/shared/utils'
import { finalizeWalletDeletion } from '@/lib/wallet/wallet-delete-finalize'
import { invalidateWalletRelatedQueriesAndNotifyOtherTabs } from '@/lib/wallet/wallet-query-cache-sync'
import { useWalletStore } from '@/stores/walletStore'

export type WalletDeletionPhase = 'idle' | 'deleting'

type WalletDeletionState = {
  phase: WalletDeletionPhase
  deletingWalletId: number | null
  deleteActiveWallet: () => Promise<void>
}

let inFlightDeletion: Promise<void> | null = null

async function readWalletDeletionContext(deletedWalletId: number): Promise<{
  deletedWalletName: string
  nextActiveWalletId: number | null
}> {
  await ensureSchemaAndDataMigrated()
  const walletRows = await getDatabase()
    .selectFrom('wallets')
    .select(['wallet_id', 'name'])
    .execute()
  const deletedWallet = walletRows.find((walletRow) => walletRow.wallet_id === deletedWalletId)
  const nextWallet = walletRows.find((walletRow) => walletRow.wallet_id !== deletedWalletId)
  return {
    deletedWalletName: deletedWallet?.name.trim() ?? '',
    nextActiveWalletId: nextWallet?.wallet_id ?? null,
  }
}

function walletDeletedToastMessage(walletName: string): string {
  if (walletName.length === 0) return 'Wallet deleted'
  return `Deleted ${walletName}`
}

async function executeActiveWalletDeletion(deletedWalletId: number): Promise<void> {
  const { deletedWalletName, nextActiveWalletId } = await readWalletDeletionContext(deletedWalletId)
  await deleteActiveWalletRecord(deletedWalletId)
  invalidateWalletRelatedQueriesAndNotifyOtherTabs(appQueryClient)
  await finalizeWalletDeletion({
    deletedWalletId,
    wasActiveWallet: true,
    nextActiveWalletId,
  })
  toast.success(walletDeletedToastMessage(deletedWalletName))
}

export const useWalletDeletionStore = create<WalletDeletionState>((set) => ({
  phase: 'idle',
  deletingWalletId: null,
  deleteActiveWallet: () => {
    if (inFlightDeletion != null) return inFlightDeletion
    const activeWalletId = useWalletStore.getState().activeWalletId
    if (activeWalletId == null) {
      return Promise.reject(new Error('Only the active wallet can be deleted'))
    }
    set({ phase: 'deleting', deletingWalletId: activeWalletId })
    let resolveDeletion!: () => void
    let rejectDeletion!: (error: unknown) => void
    const deletion = new Promise<void>((resolve, reject) => {
      resolveDeletion = resolve
      rejectDeletion = reject
    })
    inFlightDeletion = deletion
    const finishDeletion = () => {
      if (inFlightDeletion === deletion) {
        inFlightDeletion = null
      }
      set({ phase: 'idle', deletingWalletId: null })
    }
    void executeActiveWalletDeletion(activeWalletId)
      .then(() => {
        finishDeletion()
        resolveDeletion()
      })
      .catch((error: unknown) => {
        finishDeletion()
        toast.error(`Could not delete wallet: ${userFacingErrorMessage(error)}`)
        rejectDeletion(error)
      })
    return deletion
  },
}))
