import { toast } from 'sonner'

import { getDatabase, ensureSchemaAndDataMigrated } from '@/db/database'
import { deleteSetting, writeSetting } from '@/db/settings-rows'
import type { NetworkMode } from '@/stores/walletStore'
import { useWalletStore } from '@/stores/walletStore'
import { useCryptoStore } from '@/stores/cryptoStore'
import { asBadLocalChainStateError } from '@/lib/shared/bad-local-chain-state-error'
import { withEsploraFullScanRetries } from '@/lib/esplora/esplora-full-scan-retry'
import { SyncSupersededError } from '@/lib/shared/wasm-crypto-error'
import { sanitizeErrorMessageForUi } from '@/lib/shared/sanitize-error-for-ui'
import { showInitialSyncFailureToast } from '@/lib/wallet/wallet-sync-error-toast'
import {
  getEsploraUrl,
  toBitcoinNetwork,
  validateEsploraUrl,
} from '@/lib/wallet/bitcoin-utils'
import { errorMessage, userFacingLifecycleErrorMessage } from '@/lib/shared/utils'
import { signingContextForWalletLoad } from '@/lib/wallet/active-wallet-signing-load-params'
import { withPersistedChainMismatchRetry } from '@/lib/wallet/persisted-chain-mismatch'
import type { LoadWalletParams } from '@/workers/crypto-api'
import type { AddressType, BitcoinNetwork } from '@/workers/crypto-types'
import {
  updateDescriptorWalletChangeset,
  resolveDescriptorWallet,
} from '@/lib/wallet/descriptor-wallet-manager'
import { invalidateLightningDashboardQueries } from '@/lib/lightning/lightning-dashboard-sync'
import { refreshWalletStoreFromLoadedBdk } from '@/lib/wallet/onchain-bdk-store-sync'
import { invalidateOnchainDashboardQueries } from '@/lib/wallet/onchain-dashboard-sync'
import {
  orchestrateOnchainLoad,
} from '@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator'
import { startArkadeLoadAfterUnlock } from '@/lib/wallet/lifecycle/rail-load-starters'
import { startBarkLoadAfterUnlock } from '@/lib/bark/bark-session-service'
import type { OnchainSyncThenSaveParams } from '@/lib/wallet/lifecycle/onchain-sync-lifecycle-types'
import { readSettingForgettingTestnet3Base } from '@/lib/esplora/esplora-fallback-settings'
import { CUSTOM_ESPLORA_URL_KEY_PREFIX } from '@/lib/wallet/historical-signet-onchain-chain'
import { ONCHAIN_SCAN_CANCELLED_MESSAGE } from '@/lib/wallet/onchain-scan-cancelled'

async function orchestrateOnchainSyncThenSaveFromWalletUtils(
  params: OnchainSyncThenSaveParams,
): Promise<void> {
  const { orchestrateOnchainSyncThenSave } = await import(
    '@/lib/wallet/lifecycle/onchain-sync-lifecycle-orchestrator'
  )
  await orchestrateOnchainSyncThenSave(params)
}

/**
 * Update the changeset of the currently active descriptor wallet.
 * Keys by `loadedDescriptorWallet` when set (matches WASM); otherwise persisted triple.
 */
export async function updateWalletChangeset(params: {
  walletId: number
  changesetJson: string
  markFullScanDone?: boolean
  lastSuccessfulEsploraSyncAt?: string
}): Promise<void> {
  const {
    walletId,
    changesetJson,
    markFullScanDone,
    lastSuccessfulEsploraSyncAt,
  } = params
  const { loadedDescriptorWallet, networkMode, addressType, accountId } =
    useWalletStore.getState()
  const descriptorContext = loadedDescriptorWallet ?? {
    networkMode,
    addressType,
    accountId,
  }
  const network = toBitcoinNetwork(descriptorContext.networkMode)
  await updateDescriptorWalletChangeset({
    walletId,
    network,
    addressType: descriptorContext.addressType,
    accountId: descriptorContext.accountId,
    changesetJson,
    markFullScanDone,
    lastSuccessfulEsploraSyncAt,
  })
}

export function getWalletInitials(name: string): string {
  return name
    .split(' ')
    .map((word) => word[0])
    .join('')
    .toUpperCase()
    .slice(0, 2)
}

function customEsploraUrlSettingsKey(network: NetworkMode): string {
  return `${CUSTOM_ESPLORA_URL_KEY_PREFIX}${network}`
}

export async function saveCustomEsploraUrl(
  network: NetworkMode,
  url: string,
): Promise<void> {
  validateEsploraUrl(url, network)
  await ensureSchemaAndDataMigrated()
  await writeSetting(getDatabase(), customEsploraUrlSettingsKey(network), url)
}

export async function deleteCustomEsploraUrl(
  network: NetworkMode,
): Promise<void> {
  await ensureSchemaAndDataMigrated()
  await deleteSetting(getDatabase(), customEsploraUrlSettingsKey(network))
}

export async function loadCustomEsploraUrl(
  network: NetworkMode,
): Promise<string | null> {
  await ensureSchemaAndDataMigrated()
  return readSettingForgettingTestnet3Base(
    getDatabase(),
    customEsploraUrlSettingsKey(network),
  )
}

/** Stop-gap for full scan (consecutive unused addresses before stopping). Match import flow. */
const FULL_SCAN_STOP_GAP = 20

let blockchainScanGeneration = 0
let cancelledBlockchainScanGeneration = 0
let activeBlockchainScanToastId: string | number | undefined

/**
 * Drop the "Scanning blockchain…" toast when a switch or lock abandons the scan.
 * A later resolution of that scan must not apply balance onto a newer wallet.
 */
export function dismissAbandonedBlockchainScan(): void {
  cancelledBlockchainScanGeneration = blockchainScanGeneration
  if (activeBlockchainScanToastId == null) return
  toast.dismiss(activeBlockchainScanToastId)
  activeBlockchainScanToastId = undefined
}

function blockchainScanWasCancelled(generation: number): boolean {
  return generation !== 0 && generation === cancelledBlockchainScanGeneration
}

function throwIfBlockchainScanWasCancelled(generation: number): void {
  if (blockchainScanWasCancelled(generation)) {
    throw new Error(ONCHAIN_SCAN_CANCELLED_MESSAGE)
  }
}

/** Stable id so a Lab switch can dismiss a scan that is still waiting on Esplora. */
export const ONCHAIN_BLOCKCHAIN_SCAN_TOAST_ID = 'onchain-blockchain-scan'

type BlockchainScanToast = {
  scanGeneration: number
  toastId: string | number
}

/**
 * Every full scan shares one toast id. Only the newest scan may close it, so an
 * older scan settling late cannot hide the scan that is still running.
 */
function settleBlockchainScanToast(
  scanToast: BlockchainScanToast,
  outcome: 'synced' | 'dismissed',
): void {
  if (scanToast.scanGeneration !== blockchainScanGeneration) return
  if (outcome === 'synced') {
    toast.success('Wallet synced', { id: scanToast.toastId })
  } else {
    toast.dismiss(scanToast.toastId)
  }
  activeBlockchainScanToastId = undefined
}

function invalidateDashboardQueriesAfterOnchainUpdate(): void {
  invalidateLightningDashboardQueries()
  invalidateOnchainDashboardQueries()
}

/**
 * Sync the active WASM wallet against Esplora and update wallet store with
 * balance and transactions.
 *
 * @param networkMode - Current network (e.g. testnet, mainnet)
 * @param options.useFullScan - If true, run a full scan instead of incremental sync.
 *   Use after loading a wallet so we discover all txs (e.g. faucet); use false or
 *   omit for the manual Sync button (incremental sync).
 */
export async function syncActiveWalletAndUpdateState(
  networkMode: NetworkMode,
  options?: { useFullScan?: boolean; walletId?: number },
): Promise<void> {
  const customUrl = await loadCustomEsploraUrl(networkMode)
  const esploraUrl = getEsploraUrl(networkMode, customUrl)

  const { syncWallet, fullScanWallet, getBalance, getTransactionList } =
    useCryptoStore.getState()
  const { setBalance, setTransactions } = useWalletStore.getState()

  if (!esploraUrl) {
    const balance = await getBalance()
    const transactionList = await getTransactionList()
    if (onchainSyncStillTargetsActiveWallet(options?.walletId, networkMode)) {
      setBalance(balance)
      setTransactions(transactionList)
    }
    return
  }

  // Dynamic import: this module exports loadCustomEsploraUrl, which the helper reads.
  const { runWithOptionalEsploraFallback } = await import('@/lib/esplora/esplora-fallback')

  let fullScanToast: BlockchainScanToast | null = null
  if (options?.useFullScan) {
    const scanGeneration = ++blockchainScanGeneration
    const toastId = toast.loading('Scanning blockchain…', {
      id: ONCHAIN_BLOCKCHAIN_SCAN_TOAST_ID,
    })
    fullScanToast = { scanGeneration, toastId }
    activeBlockchainScanToastId = toastId
    try {
      await runWithOptionalEsploraFallback(networkMode, async (url) => {
        const scanOnce = async () => {
          throwIfBlockchainScanWasCancelled(scanGeneration)
          throwIfLoadedDescriptorLeftSync(options?.walletId, networkMode)
          await fullScanWallet(url, FULL_SCAN_STOP_GAP)
        }
        await withEsploraFullScanRetries(scanOnce)
      })
      throwIfBlockchainScanWasCancelled(scanGeneration)
    } catch (err) {
      settleBlockchainScanToast(fullScanToast, 'dismissed')
      throw err
    }
  } else {
    const syncedEsploraUrl = await runWithOptionalEsploraFallback(networkMode, async (url) => {
      throwIfLoadedDescriptorLeftSync(options?.walletId, networkMode)
      await syncWallet(url)
      throwIfLoadedDescriptorLeftSync(options?.walletId, networkMode)
      return url
    })
    const balance = await getBalance()
    // Primary repair: WASM sync_wallet runs anchor+chain reconcile after bdk_esplora.
    // This optional second call is a timing buffer if the indexer still lags.
    // See docs/esplora-bdk-anchor-reconcile.md.
    if (balance.confirmedSats === 0 && balance.untrustedPendingSats > 0) {
      throwIfLoadedDescriptorLeftSync(options?.walletId, networkMode)
      await syncWallet(syncedEsploraUrl)
    }
  }

  const balance = await getBalance()
  const transactionList = await getTransactionList()
  if (!onchainSyncStillTargetsActiveWallet(options?.walletId, networkMode)) {
    if (fullScanToast != null) {
      settleBlockchainScanToast(fullScanToast, 'dismissed')
    }
    return
  }
  if (fullScanToast != null) {
    settleBlockchainScanToast(fullScanToast, 'synced')
  }
  setBalance(balance)
  setTransactions(transactionList)
}

function onchainSyncStillTargetsActiveWallet(
  walletId: number | undefined,
  networkMode: NetworkMode,
): boolean {
  const state = useWalletStore.getState()
  if (walletId != null && state.activeWalletId !== walletId) return false
  return state.networkMode === networkMode
}

function throwIfLoadedDescriptorLeftSync(
  walletId: number | undefined,
  networkMode: NetworkMode,
): void {
  if (!onchainSyncStillTargetsActiveWallet(walletId, networkMode)) {
    throw new SyncSupersededError()
  }
}

export type DescriptorWalletEsploraSyncResult = 'completed' | 'syncFailed'

/**
 * After WASM is already loaded for a target descriptor wallet, run Esplora sync
 * (incremental or full scan) and persist full-scan completion when needed.
 * Does not set `walletStatus` — the caller owns UI state around this call.
 */
export async function syncLoadedDescriptorWalletWithEsplora(options: {
  networkMode: NetworkMode
  activeWalletId: number
  targetNetwork: BitcoinNetwork
  targetAddressType: AddressType
  targetAccountId: number
  fullScanNeeded: boolean
}): Promise<DescriptorWalletEsploraSyncResult> {
  try {
    await orchestrateOnchainSyncThenSaveFromWalletUtils({
      walletId: options.activeWalletId,
      networkMode: options.networkMode,
      addressType: options.targetAddressType,
      accountId: options.targetAccountId,
      syncKind: 'descriptorSwitch',
      useFullScan: options.fullScanNeeded,
      markFullScanDone: options.fullScanNeeded,
      descriptorWalletCoordinates: {
        network: options.targetNetwork,
        addressType: options.targetAddressType,
        accountId: options.targetAccountId,
      },
    })
    return 'completed'
  } catch (syncErr) {
    const detail = sanitizeErrorMessageForUi(errorMessage(syncErr))
    toast.error(
      detail
        ? `Sync failed after switching: ${detail}`
        : 'Sync failed after switching',
    )
    try {
      await refreshWalletStoreFromLoadedBdk()
      invalidateOnchainDashboardQueries()
    } catch {
      // Leave balance cleared if WASM is unavailable.
    }
    return 'syncFailed'
  }
}

export async function runIncrementalDashboardWalletSync(options: {
  networkMode: NetworkMode
  activeWalletId: number | null
}): Promise<void> {
  const { networkMode, activeWalletId } = options

  /**
   * Dashboard "Sync on-chain" is always incremental: it updates chain tip + revealed script
   * pubkeys so newly confirmed UTXOs become spendable. Full scan is for import, network/
   * address switch, and Full rescan — re-running it here (regtest included) can leave
   * Esplora-confirmed receives stuck as untrusted pending in BDK.
   */
  if (activeWalletId == null) {
    await syncActiveWalletAndUpdateState(networkMode, { useFullScan: false })
    invalidateDashboardQueriesAfterOnchainUpdate()
    toast.success('Wallet synced')
    return
  }

  const { addressType, accountId } = useWalletStore.getState()
  await orchestrateOnchainSyncThenSaveFromWalletUtils({
    walletId: activeWalletId,
    networkMode,
    addressType,
    accountId,
    syncKind: 'incrementalDashboard',
    useFullScan: false,
    markFullScanDone: false,
  })
  toast.success('Wallet synced')
}

/**
 * Reload the active descriptor wallet in WASM with an empty chain (same descriptors/network),
 * then refreshes {@link useWalletStore}'s receive address pointer.
 *
 * Used to recover when persisted `local_chain` does not match the Esplora indexer.
 */
export async function reloadActiveLoadedDescriptorWalletWithEmptyChain(params: {
  walletId: number
  networkMode: NetworkMode
  addressType: AddressType
  accountId: number
}): Promise<void> {
  const { walletId, networkMode, addressType, accountId } = params
  const network = toBitcoinNetwork(networkMode)
  const descriptorWallet = await resolveDescriptorWallet({
    walletId,
    targetNetwork: network,
    targetAddressType: addressType,
    targetAccountId: accountId,
  })
  const { loadWallet, getCurrentAddress } = useCryptoStore.getState()
  const { setCurrentAddress } = useWalletStore.getState()
  const signingContext = await signingContextForWalletLoad({ walletId, addressType, accountId })
  await loadWallet({
    externalDescriptor: descriptorWallet.externalDescriptor,
    internalDescriptor: descriptorWallet.internalDescriptor,
    network,
    changesetJson: descriptorWallet.changeSet,
    useEmptyChain: true,
    ...signingContext,
  })
  const address = await getCurrentAddress()
  setCurrentAddress(address)
}

/**
 * Full Esplora scan for the dashboard "Full rescan" control: re-scans the
 * address gap (same BDK path as import). Use when incremental sync cannot fix
 * a wrong balance or history.
 *
 * If the first scan fails with bad local chain state, reloads with an empty chain
 * once and retries the full scan (then persists).
 *
 * Does not add its own success toast: {@link syncActiveWalletAndUpdateState} shows
 * loading and success toasts for the full-scan path.
 */
export async function runFullScanDashboardWalletSync(options: {
  networkMode: NetworkMode
  activeWalletId: number | null
}): Promise<void> {
  const { networkMode, activeWalletId } = options

  const scanAndPersist = async () => {
    if (activeWalletId == null) {
      await syncActiveWalletAndUpdateState(networkMode, { useFullScan: true })
      invalidateDashboardQueriesAfterOnchainUpdate()
      return
    }
    const { addressType, accountId } = useWalletStore.getState()
    await orchestrateOnchainSyncThenSaveFromWalletUtils({
      walletId: activeWalletId,
      networkMode,
      addressType,
      accountId,
      syncKind: 'fullRescanDashboard',
      useFullScan: true,
      markFullScanDone: true,
    })
  }

  try {
    await scanAndPersist()
  } catch (err) {
    const badLocalChainStateError = asBadLocalChainStateError(err)
    if (badLocalChainStateError == null) {
      throw err
    }

    if (activeWalletId == null) {
      throw badLocalChainStateError
    }

    const { loadedDescriptorWallet, addressType, accountId } =
      useWalletStore.getState()
    const descriptorWalletCoordinates = loadedDescriptorWallet ?? {
      networkMode,
      addressType,
      accountId,
    }

    await reloadActiveLoadedDescriptorWalletWithEmptyChain({
      walletId: activeWalletId,
      networkMode: descriptorWalletCoordinates.networkMode,
      addressType: descriptorWalletCoordinates.addressType,
      accountId: descriptorWalletCoordinates.accountId,
    })

    await scanAndPersist()
  }
}

/**
 * Retry handler for setup initial sync (toast action, dashboard banner): re-runs
 * orchestrated full scan + save for the active wallet.
 */
export async function runInitialEsploraSync(): Promise<void> {
  const { networkMode, activeWalletId, addressType, accountId } =
    useWalletStore.getState()
  const { setInitialSyncErrorMessage } = useWalletStore.getState()

  if (activeWalletId == null) {
    setInitialSyncErrorMessage(null)
    return
  }

  const customUrl = await loadCustomEsploraUrl(networkMode)
  const esploraUrl = getEsploraUrl(networkMode, customUrl)

  if (!esploraUrl) {
    const { getBalance, getTransactionList } = useCryptoStore.getState()
    const { setBalance, setTransactions } = useWalletStore.getState()
    const balance = await getBalance()
    const transactionList = await getTransactionList()
    setBalance(balance)
    setTransactions(transactionList)
    setInitialSyncErrorMessage(null)
    return
  }

  await orchestrateOnchainSyncThenSaveFromWalletUtils({
    walletId: activeWalletId,
    networkMode,
    addressType,
    accountId,
    syncKind: 'setupInitial',
    useFullScan: true,
    markFullScanDone: true,
    awaitCompletion: true,
    throwOnError: true,
  })
  setInitialSyncErrorMessage(null)
}

/**
 * Retry handler for the create or import initial sync (toast action, dashboard banner): runs
 * {@link runInitialEsploraSync}, shows toasts, and records the error again on failure.
 */
export async function retryInitialEsploraSyncWithWalletStatus(): Promise<void> {
  const { setInitialSyncErrorMessage } = useWalletStore.getState()
  try {
    setInitialSyncErrorMessage(null)
    await runInitialEsploraSync()
    toast.success('Initial sync complete')
  } catch (err) {
    setInitialSyncErrorMessage(
      userFacingLifecycleErrorMessage(err, 'Initial sync failed'),
    )
    showInitialSyncFailureToast(err, () => {
      void retryInitialEsploraSyncWithWalletStatus()
    })
  }
}

/**
 * Loads from persisted changeset when possible. If BDK reports a persisted chain
 * that does not match the target network (e.g. testnet4 state stored under another
 * descriptor wallet slot), retries with a fresh chain for that network so the UI can recover.
 */
export type LoadWalletPersistedChainMismatchResult = {
  /** True when the persisted changeset could not be applied and a fresh chain was loaded instead. */
  usedEmptyChainFallback: boolean
}

export async function loadWalletHandlingPersistedChainMismatch(
  loadWallet: (params: LoadWalletParams) => Promise<boolean>,
  params: LoadWalletParams,
): Promise<LoadWalletPersistedChainMismatchResult> {
  const { usedEmptyChainFallback } = await withPersistedChainMismatchRetry(
    loadWallet,
    params,
  )
  return { usedEmptyChainFallback }
}

/**
 * Resolve descriptor wallet, load into WASM, set current address, start
 * auto-lock timer. Does NOT sync. Used for lab mode where there is no Esplora.
 */
export async function loadDescriptorWalletWithoutSync(params: {
  walletId: number
  networkMode: NetworkMode
  addressType: AddressType
  accountId: number
  signal?: AbortSignal
}): Promise<void> {
  const { walletId, networkMode, addressType, accountId, signal } = params
  await orchestrateOnchainLoad({
    walletId,
    networkMode,
    addressType,
    accountId,
    clearLastSyncTime: false,
    signal,
  })
  if (signal?.aborted) return
  startArkadeLoadAfterUnlock({ walletId, networkMode, allowRetryFromError: false })
  startBarkLoadAfterUnlock({ walletId, networkMode })
}

/**
 * Resolve descriptor wallet, load into WASM, set current address, start
 * auto-lock timer, then run Esplora sync (by default in the background after unlock).
 */
export async function loadDescriptorWalletAndSync(params: {
  walletId: number
  networkMode: NetworkMode
  addressType: AddressType
  accountId: number
  onSyncError?: (err: unknown) => void
  /**
   * When true, this function resolves only after Esplora sync and changeset persistence finish.
   * When false (default), unlock completes as soon as WASM is ready; sync cannot block or
   * fail the returned promise (errors go to `onSyncError` only).
   */
  awaitSync?: boolean
}): Promise<void> {
  const {
    walletId,
    networkMode,
    addressType,
    accountId,
    onSyncError,
    awaitSync = false,
  } = params

  await orchestrateOnchainLoad({
    walletId,
    networkMode,
    addressType,
    accountId,
    clearLastSyncTime: true,
  })

  startArkadeLoadAfterUnlock({ walletId, networkMode, allowRetryFromError: false })
  startBarkLoadAfterUnlock({ walletId, networkMode })

  const { orchestrateOnchainPostUnlockSync } = await import(
    '@/lib/wallet/lifecycle/onchain-sync-lifecycle-orchestrator'
  )
  await orchestrateOnchainPostUnlockSync({
    walletId,
    networkMode,
    addressType,
    accountId,
    onSyncError,
    awaitCompletion: awaitSync,
  })
}
