import { awaitInFlightWalletSecretsWrites } from '@/db/wallet-secrets-write-tracker'
import { reportArkadeSessionOpenError } from '@/lib/arkade/arkade-session-open-error-toast'
import { tearDownArkadeWorkerAndClientState } from '@/lib/arkade/arkade-session-teardown'
import { isArkadeSupportedNetworkMode } from '@/lib/arkade/arkade-endpoints'
import { isArkadeActiveForNetworkMode } from '@/lib/arkade/arkade-utils'
import {
  awaitArkadeLoadQuiescence,
  getArkadeLoadLifecycleSnapshot,
  orchestrateArkadeLoad,
} from '@/lib/wallet/lifecycle/arkade-load-lifecycle-orchestrator'
import {
  awaitArkadeSaveQuiescence,
} from '@/lib/wallet/lifecycle/arkade-save-lifecycle-orchestrator'
import {
  awaitArkadeSyncQuiescence,
} from '@/lib/wallet/lifecycle/arkade-sync-lifecycle-orchestrator'
import { getArkadeWorkerIfExists } from '@/workers/arkade-factory'
import type { NetworkMode } from '@/stores/walletStore'

/**
 * Force-teardown Arkade during network switch. Does not wait for in-flight load/sync/save
 * (a stuck Esplora scan must not block leaving Mainnet or other networks).
 */
export async function abortArkadeSessionForNetworkSwitch(): Promise<void> {
  const arkadeWorker = getArkadeWorkerIfExists()
  const loadPhase = getArkadeLoadLifecycleSnapshot().loadPhase

  if (loadPhase === 'loaded' && arkadeWorker != null) {
    try {
      await arkadeWorker.flushSdkPersistence()
      await awaitInFlightWalletSecretsWrites()
    } catch {
      // Best-effort flush before worker termination.
    }
  }

  tearDownArkadeWorkerAndClientState()
}

/**
 * Terminate Arkade workers and client state without waiting for load/sync/save or flushing
 * SDK persistence. Factory reset discards the databases, so persist must not be a precondition.
 */
export async function abortArkadeSessionForFactoryReset(): Promise<void> {
  tearDownArkadeWorkerAndClientState()
}

/**
 * Drop the in-memory Arkade session before a wallet is removed from this device.
 * In-flight load/sync/save may finish first so a persist that already started can
 * complete while the secrets row still exists. This does not flush SDK persistence:
 * `closeArkadeSession` writes the payload after the row is gone and fails with
 * "Wallet secrets for wallet N not found", which aborts deletion.
 */
export async function discardArkadeSessionForWalletDeletion(): Promise<void> {
  try {
    await awaitArkadeLoadQuiescence()
    await awaitArkadeSyncQuiescence()
    await awaitArkadeSaveQuiescence()
  } catch {
    // A failed persist must not block removing the wallet from this device.
  }
  tearDownArkadeWorkerAndClientState()
  await awaitInFlightWalletSecretsWrites()
}

/**
 * Leave the Arkade session for another wallet.
 * A session that has not finished opening is dropped immediately, so a stuck
 * init cannot block the switch. A loaded session is closed so persistence can flush.
 */
export async function closeArkadeSessionForWalletSwitch(): Promise<void> {
  if (getArkadeLoadLifecycleSnapshot().loadPhase !== 'loaded') {
    await abortArkadeSessionForNetworkSwitch()
    return
  }
  try {
    await closeArkadeSession()
  } catch {
    tearDownArkadeWorkerAndClientState()
  }
}

export async function closeArkadeSession(): Promise<void> {
  await awaitArkadeLoadQuiescence()
  await awaitArkadeSyncQuiescence()
  await awaitArkadeSaveQuiescence()

  const arkadeWorker = getArkadeWorkerIfExists()
  const sessionWasSuccessfullyLoaded =
    getArkadeLoadLifecycleSnapshot().loadPhase === 'loaded'

  if (sessionWasSuccessfullyLoaded && arkadeWorker != null) {
    await arkadeWorker.flushSdkPersistence()
    await awaitInFlightWalletSecretsWrites()
    try {
      await arkadeWorker.closeSession()
    } catch {
      // closeSession is best-effort during teardown.
    }
  }
  tearDownArkadeWorkerAndClientState()
}

export async function openArkadeSessionForWallet(params: {
  walletId: number
  networkMode: NetworkMode
}): Promise<void> {
  await orchestrateArkadeLoad(params)
}

/** @deprecated Use awaitArkadeLoadQuiescence or check load lifecycle snapshot. */
export async function awaitArkadeSessionReady(): Promise<void> {
  await awaitArkadeLoadQuiescence()
}

export async function refreshArkadeSessionAfterNetworkSwitch(params: {
  walletId: number | null
  networkMode: NetworkMode
}): Promise<void> {
  if (params.walletId == null) return
  if (
    !isArkadeActiveForNetworkMode(params.networkMode) ||
    !isArkadeSupportedNetworkMode(params.networkMode)
  ) {
    return
  }
  try {
    await openArkadeSessionForWallet({
      walletId: params.walletId,
      networkMode: params.networkMode,
    })
  } catch (error) {
    reportArkadeSessionOpenError(error)
  }
}

export { awaitArkadeLoadQuiescence } from '@/lib/wallet/lifecycle/arkade-load-lifecycle-orchestrator'
