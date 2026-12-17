import {
  useWalletStore,
  getCommittedAddressType,
  type AddressType,
} from '@/stores/walletStore'
import { walletIsUnlockedOrSyncing } from '@/lib/wallet/wallet-unlocked-status'
import { switchDescriptorWalletNow } from '@/lib/wallet/settings-switch-wallet'
import type { NetworkSwitchPhaseReporter } from '@/lib/settings/network-switch-status-messages'
import {
  enqueueNetworkSwitch,
  networkSwitchWasAborted,
} from '@/lib/settings/network-switch-abort'
import { useDashboardStore } from '@/stores/dashboardStore'

export type ExecuteSettingsAddressTypeSwitchParams = {
  targetAddressType: AddressType
  onPhase?: NetworkSwitchPhaseReporter
  /** Aborted when a newer address-type switch replaces this one. */
  signal?: AbortSignal
}

/**
 * Settings / migrations: switch committed address type, or persist preference when the wallet is locked.
 * Shares the network-switch queue. The committed network is read when this turn
 * starts, after any network switch already in the queue has committed.
 * Matches {@link useDescriptorWalletSwitchMutation} for `'addressType'`.
 */
export function executeSettingsAddressTypeSwitch(
  params: ExecuteSettingsAddressTypeSwitchParams,
): Promise<void> {
  return enqueueNetworkSwitch(() => runAddressTypeSwitch(params))
}

async function runAddressTypeSwitch(
  params: ExecuteSettingsAddressTypeSwitchParams,
): Promise<void> {
  const { targetAddressType, onPhase, signal } = params
  if (networkSwitchWasAborted(signal)) return
  if (targetAddressType === getCommittedAddressType()) {
    useDashboardStore.getState().clearAbortedNetworkSwitchLoading()
    return
  }

  const { walletStatus, networkMode, accountId, addressType: currentAddressType } =
    useWalletStore.getState()

  if (walletIsUnlockedOrSyncing(walletStatus)) {
    const loadingSignal = signal ?? new AbortController().signal
    useDashboardStore.getState().beginNetworkSwitchLoading(loadingSignal, networkMode, false)
    try {
      await switchDescriptorWalletNow({
        targetNetworkMode: networkMode,
        targetAddressType,
        targetAccountId: accountId,
        currentNetworkMode: networkMode,
        currentAddressType,
        currentAccountId: accountId,
        phaseContext: 'addressType',
        onPhase,
        signal: loadingSignal,
      })
    } finally {
      useDashboardStore.getState().endNetworkSwitchLoading(loadingSignal)
    }
    return
  }

  useWalletStore.getState().setAddressType(targetAddressType)
}
