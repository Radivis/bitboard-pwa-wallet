import {
  useWalletStore,
  getCommittedNetworkMode,
  type AddressType,
  type NetworkMode,
  type WalletStatus,
} from '@/stores/walletStore'
import { walletIsUnlockedOrSyncing } from '@/lib/wallet/wallet-unlocked-status'
import { switchDescriptorWalletNow } from '@/lib/wallet/settings-switch-wallet'
import { terminateLabWorker } from '@/workers/lab-factory'
import { refreshArkadeSessionAfterNetworkSwitch } from '@/lib/arkade/arkade-session-service'
import { reportArkadeSessionOpenError } from '@/lib/arkade/arkade-session-open-error-toast'
import { refreshBarkSessionAfterNetworkSwitch } from '@/lib/bark/bark-session-service'
import { switchToLabNetworkNow } from '@/lib/lab/switch-to-lab-network'
import type { NetworkSwitchPhaseReporter } from '@/lib/settings/network-switch-status-messages'
import {
  enqueueNetworkSwitch,
  isNetworkSwitchInFlight,
  networkSwitchWasAborted,
  startNetworkSwitch,
  trackNetworkSwitch,
} from '@/lib/settings/network-switch-abort'
import { wrapUpRailsBeforeNetworkSwitch } from '@/lib/wallet/lifecycle/wrap-up-rails-for-network-switch'
import { useDashboardStore } from '@/stores/dashboardStore'

async function switchDescriptorWalletWhileUnlockedOrSyncing(params: {
  targetNetwork: NetworkMode
  previousNetwork: NetworkMode
  addressType: AddressType
  accountId: number
  afterDescriptorSwitch?: () => void | Promise<void>
  onPhase?: NetworkSwitchPhaseReporter
  signal?: AbortSignal
}): Promise<void> {
  const {
    targetNetwork,
    previousNetwork,
    addressType,
    accountId,
    afterDescriptorSwitch,
    onPhase,
    signal,
  } = params
  await switchDescriptorWalletNow({
    targetNetworkMode: targetNetwork,
    targetAddressType: addressType,
    targetAccountId: accountId,
    currentNetworkMode: previousNetwork,
    currentAddressType: addressType,
    currentAccountId: accountId,
    onPhase,
    signal,
  })
  if (networkSwitchWasAborted(signal)) return
  await afterDescriptorSwitch?.()
}

async function switchFromLabNetwork(params: {
  setNetworkMode: (mode: NetworkMode) => void
  targetNetwork: NetworkMode
  walletStatus: WalletStatus
  addressType: AddressType
  accountId: number
  onPhase?: NetworkSwitchPhaseReporter
  signal?: AbortSignal
}): Promise<void> {
  const {
    setNetworkMode,
    targetNetwork,
    walletStatus,
    addressType,
    accountId,
    onPhase,
    signal,
  } = params
  if (walletIsUnlockedOrSyncing(walletStatus)) {
    await switchDescriptorWalletWhileUnlockedOrSyncing({
      targetNetwork,
      previousNetwork: 'lab',
      addressType,
      accountId,
      onPhase,
      signal,
      afterDescriptorSwitch: () => {
        terminateLabWorker()
      },
    })
    return
  }

  if (networkSwitchWasAborted(signal)) return
  terminateLabWorker()
  setNetworkMode(targetNetwork)
}

async function switchBetweenLiveNetworks(params: {
  setNetworkMode: (mode: NetworkMode) => void
  targetNetwork: NetworkMode
  previousNetwork: NetworkMode
  walletStatus: WalletStatus
  addressType: AddressType
  accountId: number
  onPhase?: NetworkSwitchPhaseReporter
  signal?: AbortSignal
}): Promise<void> {
  const {
    setNetworkMode,
    targetNetwork,
    previousNetwork,
    walletStatus,
    addressType,
    accountId,
    onPhase,
    signal,
  } = params
  if (!walletIsUnlockedOrSyncing(walletStatus)) {
    if (networkSwitchWasAborted(signal)) return
    setNetworkMode(targetNetwork)
    return
  }

  await switchDescriptorWalletWhileUnlockedOrSyncing({
    targetNetwork,
    previousNetwork,
    addressType,
    accountId,
    onPhase,
    signal,
  })
}

export type ExecuteNetworkSwitchParams = {
  targetNetwork: NetworkMode
  onPhase?: NetworkSwitchPhaseReporter
  /** When omitted, this switch aborts whatever network switch is still running. */
  signal?: AbortSignal
}

/**
 * Network selector: lab ↔ live routing, phase lines, and locked-wallet shortcuts.
 */
export function executeNetworkSwitch(
  params: ExecuteNetworkSwitchParams,
): Promise<void> {
  const currentMode = getCommittedNetworkMode()
  // Idle re-selection is a no-op. While a switch is still running, choosing
  // the committed network aborts that switch and loads this network again.
  if (params.targetNetwork === currentMode && !isNetworkSwitchInFlight()) {
    return Promise.resolve()
  }

  const signal = params.signal ?? startNetworkSwitch()
  const dashboardStore = useDashboardStore.getState()
  dashboardStore.beginNetworkSwitchLoading(signal, params.targetNetwork, true)
  const switchPromise = enqueueNetworkSwitch(async () => {
    try {
      await runNetworkSwitch({ ...params, signal })
    } finally {
      useDashboardStore.getState().endNetworkSwitchLoading(signal)
    }
  })
  trackNetworkSwitch(switchPromise, params.targetNetwork)
  return switchPromise
}

async function runNetworkSwitch(
  params: ExecuteNetworkSwitchParams & { signal: AbortSignal },
): Promise<void> {
  const { targetNetwork, onPhase, signal } = params
  const setNetworkMode = useWalletStore.getState().setNetworkMode
  const currentMode = getCommittedNetworkMode()
  const { walletStatus, activeWalletId, addressType, accountId } = useWalletStore.getState()
  const reportPhase: NetworkSwitchPhaseReporter = (message) => {
    if (signal.aborted) return
    onPhase?.(message)
  }
  const previousNetworkMode = currentMode

  // Rails finish the committed network and any superseded switch target first.
  // A switch that loads a descriptor wallet does this itself, right before the load.
  if (!switchLoadsDescriptorWallet(walletStatus, activeWalletId)) {
    await wrapUpRailsBeforeNetworkSwitch()
    if (networkSwitchWasAborted(signal)) return
  }

  if (targetNetwork === 'lab') {
    const switchedToLab = await switchToLabNetworkNow({
      previousNetworkMode,
      walletStatus,
      addressType,
      accountId,
      onPhase: reportPhase,
      signal,
    })
    if (networkSwitchWasAborted(signal)) return
    if (!switchedToLab) {
      throw new Error('Failed to start lab')
    }
    return
  }

  if (previousNetworkMode === 'lab') {
    await switchFromLabNetwork({
      setNetworkMode,
      targetNetwork,
      walletStatus,
      addressType,
      accountId,
      onPhase: reportPhase,
      signal,
    })
  } else {
    await switchBetweenLiveNetworks({
      setNetworkMode,
      targetNetwork,
      previousNetwork: previousNetworkMode,
      walletStatus,
      addressType,
      accountId,
      onPhase: reportPhase,
      signal,
    })
  }

  if (networkSwitchWasAborted(signal)) return

  const committedWalletId = useWalletStore.getState().activeWalletId
  void refreshArkadeSessionAfterNetworkSwitch({
    walletId: committedWalletId,
    networkMode: targetNetwork,
  }).catch(reportArkadeSessionOpenError)
  void refreshBarkSessionAfterNetworkSwitch({
    walletId: committedWalletId,
    networkMode: targetNetwork,
  })
}

/**
 * `switchDescriptorWalletNow` and the lab wallet load wrap up rails themselves
 * when an unlocked wallet is replaced.
 */
function switchLoadsDescriptorWallet(
  walletStatus: WalletStatus,
  activeWalletId: number | null,
): boolean {
  return walletIsUnlockedOrSyncing(walletStatus) && activeWalletId != null
}
