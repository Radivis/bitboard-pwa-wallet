import { awaitInFlightWalletSecretsWrites } from '@/db/wallet-secrets-write-tracker'
import { removeLightningConnectionsHydrationQueries } from '@/lib/lightning/lightning-connections-hydration'
import {
  awaitLightningPaymentQuiescence,
  LightningWorkerTerminatedError,
  rejectOnLightningWorkerTermination,
} from '@/lib/lightning/lightning-rpc-inflight'
import { removeOnchainDashboardQueries } from '@/lib/wallet/onchain-dashboard-sync'
import { useLightningStore } from '@/stores/lightningStore'
import { useWalletStore } from '@/stores/walletStore'
import { useCryptoStore } from '@/stores/cryptoStore'
import { clearAutoLockTimer, clearLegacySessionState } from '@/stores/sessionStore'
import { getLightningWorkerIfExists, terminateLightningWorker } from '@/workers/lightning/factory'
import { resetSecretsChannel } from '@/workers/secrets-channel'

/** A terminated worker has already dropped the wallet's connection strings. */
async function forgetDeletedWalletInLightningWorker(walletId: number): Promise<void> {
  const lightningWorker = getLightningWorkerIfExists()
  if (lightningWorker == null) return
  try {
    await rejectOnLightningWorkerTermination(lightningWorker.forgetLightningWallet(walletId))
  } catch (error) {
    if (!(error instanceof LightningWorkerTerminatedError)) {
      throw error
    }
  }
}

/**
 * After a wallet row and secrets are removed from SQLite: drop Lightning UI state for
 * that id, and drop its NWC connection strings and clients from the lightning worker.
 * If it was the active wallet, lock or switch like a wallet change and tear down the
 * crypto and lightning workers so no deleted material stays in memory. The lightning
 * worker waits for an in-flight payment first.
 * The delete mutation already discarded the Arkade session while the secrets row still
 * existed. Do not discard or flush again here.
 */
export async function finalizeWalletDeletion(params: {
  deletedWalletId: number
  wasActiveWallet: boolean
  nextActiveWalletId: number | null
}): Promise<void> {
  const { deletedWalletId, wasActiveWallet, nextActiveWalletId } = params

  useLightningStore.getState().removeLightningStateForWallet(deletedWalletId)

  if (!wasActiveWallet) {
    await forgetDeletedWalletInLightningWorker(deletedWalletId)
    return
  }

  await awaitInFlightWalletSecretsWrites()
  clearAutoLockTimer()
  removeLightningConnectionsHydrationQueries()
  removeOnchainDashboardQueries()
  useLightningStore.getState().purgeLightningConnectionsFromMemory()

  if (nextActiveWalletId === null) {
    useWalletStore.getState().resetWallet()
  } else {
    useWalletStore.getState().lockWallet()
    useWalletStore.getState().setActiveWallet(nextActiveWalletId)
  }

  useCryptoStore.getState().terminateWorker()
  resetSecretsChannel()
  clearLegacySessionState()
  await awaitLightningPaymentQuiescence()
  terminateLightningWorker()
}
