import { toast } from 'sonner'
import type { NetworkMode, AddressType } from '@/stores/walletStore'
import { useWalletStore } from '@/stores/walletStore'
import { useCryptoStore } from '@/stores/cryptoStore'
import { signingContextForWalletLoad } from '@/lib/wallet/active-wallet-signing-load-params'
import { toBitcoinNetwork } from '@/lib/wallet/bitcoin-utils'
import { errorMessage } from '@/lib/shared/utils'
import { tryMapWalletSecretsError } from '@/lib/wallet/wallet-secrets-error-messages'
import { isBenignNoActiveWalletError } from '@/lib/shared/wasm-crypto-error'
import {
  updateDescriptorWalletChangeset,
  resolveDescriptorWallet,
} from '@/lib/wallet/descriptor-wallet-manager'
import {
  loadWalletHandlingPersistedChainMismatch,
  syncLoadedDescriptorWalletWithEsplora,
} from '@/lib/wallet/wallet-utils'
import { refreshWalletStoreFromLoadedBdk } from '@/lib/wallet/onchain-bdk-store-sync'
import { invalidateOnchainDashboardQueries } from '@/lib/wallet/onchain-dashboard-sync'
import { withWalletWriterLock } from '@/lib/shared/opfs-writer-lock'
import {
  noteOnchainWasmDescriptorScope,
  outgoingChangesetPersistScope,
  rememberAbortedDestinationInWasm,
  wrapUpAbortedOnchainSwitchLoad,
} from '@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator'
import {
  wrapUpOnchainBeforeDescriptorSwitch,
  wrapUpRailsBeforeNetworkSwitch,
} from '@/lib/wallet/lifecycle/wrap-up-rails-for-network-switch'
import {
  exportChangesetForNetworkSwitch,
  shouldSkipOutgoingDescriptorSaveOnSyncError,
} from '@/lib/wallet/lifecycle/onchain-descriptor-mutation-guard'
import {
  loadingTargetAddressTypeMessage,
  loadingTargetNetworkMessage,
  savingPreviousAddressTypeMessage,
  savingPreviousNetworkMessage,
  syncingTargetNetworkMessage,
  type NetworkSwitchPhaseReporter,
} from '@/lib/settings/network-switch-status-messages'
import {
  enqueueNetworkSwitch,
  networkSwitchWasAborted,
} from '@/lib/settings/network-switch-abort'
import { detachInFlightOnchainSyncForWalletReplacement } from '@/lib/wallet/lifecycle/onchain-sync-attempt'

export type SwitchDescriptorPhaseContext = 'network' | 'addressType'

/**
 * Switch the active descriptor wallet to match the new parameters.
 * Saves the current WASM wallet state, resolves the new descriptor wallet,
 * loads it into WASM, and syncs (non-lab targets only).
 *
 * Contract:
 * - Load phase (resolve + loadWallet + address): on failure, rejects after toast — callers must not commit new network/address in the store.
 * - Sync phase (Esplora): on failure after a successful load, still resolves — callers should commit store so UI matches WASM. Status returns to `unlocked` so the user can use Sync to retry; an error toast explains the failed sync.
 */
export function switchDescriptorWallet(params: {
  targetNetworkMode: NetworkMode
  targetAddressType: AddressType
  targetAccountId: number
  currentNetworkMode: NetworkMode
  currentAddressType: AddressType
  currentAccountId: number
  /** Settings UI: reflects save → load → sync so long switches are understandable. */
  onPhase?: NetworkSwitchPhaseReporter
  /** Network card vs address-type card copy for phase lines. */
  phaseContext?: SwitchDescriptorPhaseContext
  /** Aborted when a newer network or address-type switch replaces this one. */
  signal?: AbortSignal
}): Promise<void> {
  return enqueueNetworkSwitch(() => switchDescriptorWalletNow(params))
}

export async function switchDescriptorWalletNow(params: {
  targetNetworkMode: NetworkMode
  targetAddressType: AddressType
  targetAccountId: number
  currentNetworkMode: NetworkMode
  currentAddressType: AddressType
  currentAccountId: number
  onPhase?: NetworkSwitchPhaseReporter
  phaseContext?: SwitchDescriptorPhaseContext
  signal?: AbortSignal
}): Promise<void> {
  const {
    targetNetworkMode,
    targetAddressType,
    targetAccountId,
    currentNetworkMode,
    currentAddressType,
    currentAccountId,
    onPhase,
    phaseContext = 'network',
    signal,
  } = params
  const { activeWalletId } = useWalletStore.getState()
  if (!activeWalletId) {
    throw new Error(
      'Cannot switch descriptor wallet: no active wallet or session',
    )
  }

  const { loadWallet, getCurrentAddress } = useCryptoStore.getState()
  const {
    setWalletStatus,
    setCurrentAddress,
    commitLoadedDescriptorWallet,
    setBalance,
    setTransactions,
    setLastSyncTime,
  } = useWalletStore.getState()

  let destinationLoadedIntoWasm = false

  try {
    // On-chain load and save settle first. Address type stays on the same
    // network, so Arkade and Bark are left running. Lightning is an external
    // NWC wallet and is left running for both kinds of switch.
    if (phaseContext === 'addressType') {
      await wrapUpOnchainBeforeDescriptorSwitch()
    } else {
      await wrapUpRailsBeforeNetworkSwitch()
    }
    if (networkSwitchWasAborted(signal)) return

    await withWalletWriterLock(async () => {
      const initialScope = {
        walletId: activeWalletId,
        networkMode: currentNetworkMode,
        addressType: currentAddressType,
        accountId: currentAccountId,
      }
      const persistScope = outgoingChangesetPersistScope(initialScope)
      const skipOutgoingSave = shouldSkipOutgoingDescriptorSaveOnSyncError()

      if (persistScope != null && !skipOutgoingSave) {
        try {
          const currentChangeset = await exportChangesetForNetworkSwitch()
          onPhase?.(
            phaseContext === 'addressType'
              ? savingPreviousAddressTypeMessage(persistScope.addressType)
              : savingPreviousNetworkMessage(persistScope.networkMode),
          )
          await updateDescriptorWalletChangeset({
            walletId: activeWalletId,
            network: toBitcoinNetwork(persistScope.networkMode),
            addressType: persistScope.addressType,
            accountId: persistScope.accountId,
            changesetJson: currentChangeset,
          })
        } catch (err) {
          if (!isBenignNoActiveWalletError(err)) {
            throw err
          }
        }
      }

      if (networkSwitchWasAborted(signal)) return

      onPhase?.(
        phaseContext === 'addressType'
          ? loadingTargetAddressTypeMessage(targetAddressType)
          : loadingTargetNetworkMessage(targetNetworkMode),
      )

      // Drop previous descriptor wallet balance/tx UI so the dashboard never shows another network's totals.
      setCurrentAddress(null)
      setBalance(null)
      setTransactions([])
      setLastSyncTime(null)

      const targetNetwork = toBitcoinNetwork(targetNetworkMode)
      const descriptorWallet = await resolveDescriptorWallet({
        walletId: activeWalletId,
        targetNetwork,
        targetAddressType,
        targetAccountId,
      })

      const signingContext = await signingContextForWalletLoad({
        walletId: activeWalletId,
        addressType: targetAddressType,
        accountId: targetAccountId,
      })
      // A finished scan can still be waiting to export. Detach it before WASM
      // is replaced so that export cannot store this destination on the previous descriptor.
      detachInFlightOnchainSyncForWalletReplacement()
      const { usedEmptyChainFallback } =
        await loadWalletHandlingPersistedChainMismatch(loadWallet, {
          externalDescriptor: descriptorWallet.externalDescriptor,
          internalDescriptor: descriptorWallet.internalDescriptor,
          network: targetNetwork,
          changesetJson: descriptorWallet.changeSet,
          useEmptyChain: false,
          ...signingContext,
        })
      destinationLoadedIntoWasm = true

      const address = await getCurrentAddress()
      if (networkSwitchWasAborted(signal)) {
        wrapUpAbortedOnchainSwitchLoad({
          walletId: activeWalletId,
          networkMode: targetNetworkMode,
          addressType: targetAddressType,
          accountId: targetAccountId,
        })
        return
      }
      noteOnchainWasmDescriptorScope({
        walletId: activeWalletId,
        networkMode: targetNetworkMode,
        addressType: targetAddressType,
        accountId: targetAccountId,
      })
      setCurrentAddress(address)
      commitLoadedDescriptorWallet({
        networkMode: targetNetworkMode,
        addressType: targetAddressType,
        accountId: targetAccountId,
      })

      if (targetNetworkMode !== 'lab') {
        await refreshWalletStoreFromLoadedBdk()
        // Stale-banner query caches per descriptor wallet persisted `lastSuccessfulEsploraSyncAt`.
        // After switch we cleared lastSyncTime and repopulated balance/txs from BDK; invalidate
        // so the dashboard refetches metadata for the new descriptor wallet before Esplora sync runs.
        invalidateOnchainDashboardQueries()
      }

      if (networkSwitchWasAborted(signal)) return

      if (targetNetworkMode !== 'lab') {
        onPhase?.(syncingTargetNetworkMessage(targetNetworkMode))
        const fullScanNeeded =
          !descriptorWallet.fullScanDone ||
          usedEmptyChainFallback
        // The scan keeps running after the switch resolves. Awaiting it held the
        // network buttons disabled for as long as the public indexer took.
        void syncLoadedDescriptorWalletWithEsplora({
          networkMode: targetNetworkMode,
          activeWalletId,
          targetNetwork,
          targetAddressType,
          targetAccountId,
          fullScanNeeded,
        })
      } else {
        setWalletStatus('unlocked')
      }
    })
  } catch (err) {
    if (networkSwitchWasAborted(signal)) {
      if (destinationLoadedIntoWasm) {
        rememberAbortedDestinationInWasm({
          walletId: activeWalletId,
          networkMode: targetNetworkMode,
          addressType: targetAddressType,
          accountId: targetAccountId,
        })
      }
      return
    }
    const message = toUserFriendlySwitchError(err)
    const detail = errorMessage(err)
    toast.error(
      message === 'Failed to switch descriptor wallet'
        ? `${message}: ${detail}`
        : message,
    )
    throw err
  }
}

export function toUserFriendlySwitchError(err: unknown): string {
  return tryMapWalletSecretsError(err) ?? 'Failed to switch descriptor wallet'
}
