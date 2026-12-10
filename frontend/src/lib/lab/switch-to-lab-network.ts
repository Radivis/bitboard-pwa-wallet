import { toast } from 'sonner'
import {
  useWalletStore,
  type AddressType,
  type NetworkMode,
  type WalletStatus,
} from '@/stores/walletStore'
import { walletIsUnlockedOrSyncing } from '@/lib/wallet/wallet-unlocked-status'
import { updateDescriptorWalletChangeset } from '@/lib/wallet/descriptor-wallet-manager'
import { withWalletWriterLock } from '@/lib/shared/opfs-writer-lock'
import {
  exportChangesetForNetworkSwitch,
  shouldSkipOutgoingDescriptorSaveOnSyncError,
} from '@/lib/wallet/lifecycle/onchain-descriptor-mutation-guard'
import { loadDescriptorWalletWithoutSync } from '@/lib/wallet/wallet-utils'
import { outgoingChangesetPersistScope } from '@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator'
import { wrapUpRailsBeforeNetworkSwitch } from '@/lib/wallet/lifecycle/wrap-up-rails-for-network-switch'
import { toBitcoinNetwork } from '@/lib/wallet/bitcoin-utils'
import { terminateLabWorker } from '@/workers/lab-factory'
import { appQueryClient } from '@/lib/shared/app-query-client'
import { prefetchLabChainState } from '@/hooks/useLabChainStateQuery'
import { errorMessage } from '@/lib/shared/utils'
import {
  loadingTargetNetworkMessage,
  savingPreviousNetworkMessage,
  type NetworkSwitchPhaseReporter,
} from '@/lib/settings/network-switch-status-messages'
import {
  enqueueNetworkSwitch,
  networkSwitchWasAborted,
  startNetworkSwitch,
  trackNetworkSwitch,
} from '@/lib/settings/network-switch-abort'
import { useDashboardStore } from '@/stores/dashboardStore'

/**
 * When switching *to* lab with an active WASM wallet: persist the current
 * network’s descriptor wallet state to storage, then load the lab wallet in
 * memory without starting sync. Skipped when there is no session password /
 * active wallet, or when export/update fails (e.g. wallet not initialized yet).
 */
async function persistAndLoadLabWalletIfUnlockedOrSyncing(params: {
  walletStatus: WalletStatus
  previousNetworkMode: NetworkMode
  addressType: AddressType
  accountId: number
  onPhase?: NetworkSwitchPhaseReporter
  signal?: AbortSignal
}): Promise<void> {
  const {
    walletStatus,
    previousNetworkMode,
    addressType,
    accountId,
    onPhase,
    signal,
  } = params
  if (!walletIsUnlockedOrSyncing(walletStatus)) return

  const activeWalletId = useWalletStore.getState().activeWalletId
  if (!activeWalletId) return

  try {
    await wrapUpRailsBeforeNetworkSwitch()
    if (networkSwitchWasAborted(signal)) return

    await withWalletWriterLock(async () => {
      const persistScope = outgoingChangesetPersistScope({
        walletId: activeWalletId,
        networkMode: previousNetworkMode,
        addressType,
        accountId,
      })
      if (persistScope != null && !shouldSkipOutgoingDescriptorSaveOnSyncError()) {
        try {
          const currentChangeset = await exportChangesetForNetworkSwitch()
          onPhase?.(savingPreviousNetworkMessage(persistScope.networkMode))
          await updateDescriptorWalletChangeset({
            walletId: activeWalletId,
            network: toBitcoinNetwork(persistScope.networkMode),
            addressType: persistScope.addressType,
            accountId: persistScope.accountId,
            changesetJson: currentChangeset,
          })
        } catch {
          // No active WASM wallet yet (e.g., first load) -- safe to skip
        }
      }

      if (networkSwitchWasAborted(signal)) return

      onPhase?.(loadingTargetNetworkMessage('lab'))

      await loadDescriptorWalletWithoutSync({
        walletId: activeWalletId,
        networkMode: 'lab',
        addressType,
        accountId,
        signal,
      })
    })
  } catch {
    // Quiescence or load failed without active WASM wallet — safe to skip persist
  }
}

export type SwitchToLabNetworkParams = {
  previousNetworkMode: NetworkMode
  walletStatus: WalletStatus
  addressType: AddressType
  accountId: number
  onPhase?: NetworkSwitchPhaseReporter
  /** Aborted when a newer network switch replaces this one. */
  signal?: AbortSignal
}

/**
 * Tear down any lab worker, optionally sync wallet state into lab mode, warm
 * chain state for queries, then set network to lab. Returns whether the switch
 * completed successfully (network is lab in store).
 */
export function switchToLabNetwork(params: SwitchToLabNetworkParams): Promise<boolean> {
  const signal = params.signal ?? startNetworkSwitch()
  useDashboardStore.getState().beginNetworkSwitchLoading(signal, 'lab', true)
  const labSwitch = enqueueNetworkSwitch(async () => {
    try {
      return await switchToLabNetworkNow({ ...params, signal })
    } finally {
      useDashboardStore.getState().endNetworkSwitchLoading(signal)
    }
  })
  trackNetworkSwitch(labSwitch)
  return labSwitch
}

export async function switchToLabNetworkNow(
  params: SwitchToLabNetworkParams,
): Promise<boolean> {
  const {
    previousNetworkMode,
    walletStatus,
    addressType,
    accountId,
    onPhase,
    signal,
  } = params
  try {
    if (networkSwitchWasAborted(signal)) return false
    terminateLabWorker()
    await persistAndLoadLabWalletIfUnlockedOrSyncing({
      walletStatus,
      previousNetworkMode,
      addressType,
      accountId,
      onPhase,
      signal,
    })
    if (networkSwitchWasAborted(signal)) return false
    await prefetchLabChainState(appQueryClient)
    if (networkSwitchWasAborted(signal)) return false
    if (!walletIsUnlockedOrSyncing(walletStatus)) {
      useWalletStore.getState().setNetworkMode('lab')
    }
    return true
  } catch (err) {
    toast.error(errorMessage(err) || 'Failed to start lab')
    return false
  }
}
