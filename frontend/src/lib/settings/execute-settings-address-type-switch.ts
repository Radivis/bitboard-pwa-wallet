import {
  useWalletStore,
  getCommittedAddressType,
  type AddressType,
} from '@/stores/walletStore'
import { walletIsUnlockedOrSyncing } from '@/lib/wallet/wallet-unlocked-status'
import { switchDescriptorWallet } from '@/lib/wallet/settings-switch-wallet'
import type { NetworkSwitchPhaseReporter } from '@/lib/settings/network-switch-status-messages'

export type ExecuteSettingsAddressTypeSwitchParams = {
  targetAddressType: AddressType
  onPhase?: NetworkSwitchPhaseReporter
  /** Aborted when a newer address-type switch replaces this one. */
  signal?: AbortSignal
}

/**
 * Settings / migrations: switch committed address type, or persist preference when the wallet is locked.
 * Matches {@link useDescriptorWalletSwitchMutation} for `'addressType'`.
 */
export async function executeSettingsAddressTypeSwitch(
  params: ExecuteSettingsAddressTypeSwitchParams,
): Promise<void> {
  const { targetAddressType, onPhase, signal } = params
  if (targetAddressType === getCommittedAddressType()) return

  const { walletStatus, networkMode, accountId, addressType: currentAddressType } =
    useWalletStore.getState()

  if (walletIsUnlockedOrSyncing(walletStatus)) {
    await switchDescriptorWallet({
      targetNetworkMode: networkMode,
      targetAddressType,
      targetAccountId: accountId,
      currentNetworkMode: networkMode,
      currentAddressType,
      currentAccountId: accountId,
      phaseContext: 'addressType',
      onPhase,
      signal,
    })
    return
  }

  useWalletStore.getState().setAddressType(targetAddressType)
}
