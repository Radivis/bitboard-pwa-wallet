import type { QueryClient } from '@tanstack/react-query'
import { ensureSchemaAndDataMigrated, getDatabase } from '@/db/database'
import { setWalletNoMnemonicBackupFlag } from '@/db/wallet-no-mnemonic-backup'
import {
  persistNewWalletWithSecrets,
  type SplitWalletSecretsEncryptedBlobs,
} from '@/db/wallet-persistence'
import { closeArkadeSessionForWalletSwitch } from '@/lib/arkade/arkade-session-service'
import { closeBarkSessionForWalletChange } from '@/lib/bark/bark-session-service'
import { suggestDefaultWalletName } from '@/lib/wallet/default-wallet-name'
import { toBitcoinNetwork } from '@/lib/wallet/bitcoin-utils'
import { orchestrateOnchainSetupAfterPersist } from '@/lib/wallet/lifecycle/onchain-setup-lifecycle'
import { orchestrateLock } from '@/lib/wallet/lifecycle/lock-lifecycle-orchestrator'
import { retryInitialEsploraSyncWithWalletStatus } from '@/lib/wallet/wallet-utils'
import { showInitialSyncFailureToast } from '@/lib/wallet/wallet-sync-error-toast'
import { invalidateWalletRelatedQueriesAndNotifyOtherTabs } from '@/lib/wallet/wallet-query-cache-sync'
import { ensureWalletSecretsSession } from '@/lib/wallet/wallet-secrets-session'
import { sanitizeErrorMessageForUi } from '@/lib/shared/sanitize-error-for-ui'
import { errorMessage } from '@/lib/shared/utils'
import { startAutoLockTimer } from '@/stores/sessionStore'
import { useWalletStore, type NetworkMode } from '@/stores/walletStore'
import { ensureSecretsChannel } from '@/workers/secrets-channel'
import {
  releasePreviousWalletDashboardSession,
  startArkadeSessionForNewWallet,
  startBarkSessionForNewWallet,
} from '@/lib/wallet/new-wallet-dashboard-session'

export type NewWalletRowInsert = {
  name: string
  createdAt: string
}

export type PersistAndActivateNewWalletParams = {
  encryptedBlobs: SplitWalletSecretsEncryptedBlobs
  firstAddress: string
  markNoMnemonicBackup: boolean
  existingWalletNames: readonly string[]
  insertWalletRow: (walletRow: NewWalletRowInsert) => Promise<number>
  queryClient: QueryClient
}

export type EncryptedNewWalletResult = {
  encryptedPayload: SplitWalletSecretsEncryptedBlobs['payload']
  encryptedMnemonic: SplitWalletSecretsEncryptedBlobs['mnemonic']
  walletResult: { firstAddress: string }
}

/** Shared shape of createWalletAndEncryptSecrets and importWalletAndEncryptSecrets. */
export function newWalletPersistFieldsFromEncryptResult(
  encryptResult: EncryptedNewWalletResult,
): Pick<PersistAndActivateNewWalletParams, 'encryptedBlobs' | 'firstAddress'> {
  return {
    encryptedBlobs: {
      payload: encryptResult.encryptedPayload,
      mnemonic: encryptResult.encryptedMnemonic,
    },
    firstAddress: encryptResult.walletResult.firstAddress,
  }
}

/**
 * Opens the secrets session and worker channel, then maps the active network
 * for create/import encryption calls.
 */
export async function prepareNewWalletEncryption(
  appPassword: string | undefined,
  networkMode: NetworkMode,
) {
  await ensureWalletSecretsSession(appPassword)
  await ensureSecretsChannel()
  return toBitcoinNetwork(networkMode)
}

function clearStaleDashboardState(): void {
  const walletState = useWalletStore.getState()
  walletState.setBalance(null)
  walletState.setTransactions([])
  walletState.setLastSyncTime(null)
  walletState.setCurrentAddress(null)
}

function activateNewWallet(walletId: number, firstAddress: string): void {
  const walletState = useWalletStore.getState()
  releasePreviousWalletDashboardSession(walletId)
  walletState.clearArkadeDashboardState()
  walletState.setActiveWallet(walletId)
  walletState.setCurrentAddress(firstAddress)
  walletState.commitLoadedDescriptorWallet({
    networkMode: walletState.networkMode,
    addressType: walletState.addressType,
    accountId: walletState.accountId,
  })
  walletState.setWalletStatus('unlocked')
  startArkadeSessionForNewWallet(walletId, walletState.networkMode)
  startBarkSessionForNewWallet(walletId, walletState.networkMode)
  startAutoLockTimer(() => void orchestrateLock())
}

function recordInitialSyncFailure(setupError: unknown): void {
  const syncErrorMessage =
    sanitizeErrorMessageForUi(errorMessage(setupError) ?? String(setupError)) ||
    'Initial sync failed'
  useWalletStore.getState().setInitialSyncErrorMessage(syncErrorMessage)
  showInitialSyncFailureToast(setupError, () => {
    void retryInitialEsploraSyncWithWalletStatus()
  })
}

async function runInitialOnchainSetup(walletId: number): Promise<void> {
  const walletState = useWalletStore.getState()
  const { networkMode, addressType, accountId } = walletState
  useWalletStore.getState().setInitialSyncErrorMessage(null)
  try {
    await orchestrateOnchainSetupAfterPersist({
      walletId,
      networkMode,
      addressType,
      accountId,
      onSyncError: recordInitialSyncFailure,
    })
  } catch (setupError: unknown) {
    recordInitialSyncFailure(setupError)
  }
}

/**
 * Inserts a wallet row and encrypted secrets, activates it, and loads it.
 * The first Esplora scan starts in the background and does not delay navigation.
 * Sync failure is recorded and toasted; it does not reject.
 */
export async function persistAndActivateNewWallet(
  params: PersistAndActivateNewWalletParams,
): Promise<number> {
  const {
    encryptedBlobs,
    firstAddress,
    markNoMnemonicBackup,
    existingWalletNames,
    insertWalletRow,
    queryClient,
  } = params

  await ensureSchemaAndDataMigrated()
  const walletDb = getDatabase()
  let walletId: number
  try {
    walletId = await persistNewWalletWithSecrets({
      walletDb,
      insertWalletRow: () =>
        insertWalletRow({
          name: suggestDefaultWalletName(existingWalletNames),
          createdAt: new Date().toISOString(),
        }),
      encryptedBlobs,
    })
  } catch (secretsError) {
    invalidateWalletRelatedQueriesAndNotifyOtherTabs(queryClient)
    throw secretsError
  }

  if (markNoMnemonicBackup) {
    await setWalletNoMnemonicBackupFlag(walletDb, walletId)
    invalidateWalletRelatedQueriesAndNotifyOtherTabs(queryClient)
  }

  await closeArkadeSessionForWalletSwitch()
  await closeBarkSessionForWalletChange()
  clearStaleDashboardState()
  activateNewWallet(walletId, firstAddress)
  await runInitialOnchainSetup(walletId)
  return walletId
}
