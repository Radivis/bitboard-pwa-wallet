import { abortArkadeSessionForNetworkSwitch } from '@/lib/arkade/arkade-session-service'
import { abortBarkSessionForNetworkSwitch } from '@/lib/bark/bark-session-service'
import { awaitArkadeLoadQuiescence } from '@/lib/wallet/lifecycle/arkade-load-lifecycle-orchestrator'
import { awaitArkadeSaveQuiescence } from '@/lib/wallet/lifecycle/arkade-save-lifecycle-orchestrator'
import { awaitArkadeSyncQuiescence } from '@/lib/wallet/lifecycle/arkade-sync-lifecycle-orchestrator'
import { awaitBarkLoadQuiescence } from '@/lib/wallet/lifecycle/bark-load-lifecycle-orchestrator'
import { awaitBarkSyncQuiescence } from '@/lib/wallet/lifecycle/bark-sync-lifecycle-orchestrator'
import { awaitLightningLoadQuiescence } from '@/lib/wallet/lifecycle/lightning-load-lifecycle-orchestrator'
import { awaitLightningSaveQuiescence } from '@/lib/wallet/lifecycle/lightning-save-lifecycle-orchestrator'
import { awaitLightningSyncQuiescence } from '@/lib/wallet/lifecycle/lightning-sync-lifecycle-orchestrator'
import {
  awaitAbortedOnchainSwitchLoadWrapUp,
  awaitOnchainLoadQuiescence,
} from '@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator'
import { awaitOnchainSaveQuiescence } from '@/lib/wallet/lifecycle/onchain-save-lifecycle-orchestrator'
import { abandonInFlightOnchainSync } from '@/lib/wallet/lifecycle/onchain-sync-lifecycle-orchestrator'

/**
 * Finish the network we were on and the network a superseded switch had started
 * loading, before the next descriptor wallet is loaded.
 *
 * The rails wrap up together. On-chain still persists its changeset before
 * abandoning a scan, because that abandon terminates the crypto worker.
 */
export async function wrapUpRailsBeforeNetworkSwitch(): Promise<void> {
  await settleRailWrapUps([
    wrapUpOnchainRail(),
    wrapUpArkadeRail(),
    wrapUpBarkRail(),
    wrapUpLightningRail(),
  ])
}

async function wrapUpOnchainRail(): Promise<void> {
  const persistedOrLoaded = await Promise.allSettled([
    awaitAbortedOnchainSwitchLoadWrapUp(),
    awaitOnchainLoadQuiescence(),
  ])
  await abandonInFlightOnchainSync()
  await awaitOnchainSaveQuiescence()
  throwFirstRailWrapUpFailure(persistedOrLoaded)
}

async function wrapUpArkadeRail(): Promise<void> {
  await abortArkadeSessionForNetworkSwitch()
  await Promise.all([
    awaitArkadeLoadQuiescence(),
    awaitArkadeSyncQuiescence(),
    awaitArkadeSaveQuiescence(),
  ])
}

async function wrapUpBarkRail(): Promise<void> {
  abortBarkSessionForNetworkSwitch()
  await Promise.all([awaitBarkLoadQuiescence(), awaitBarkSyncQuiescence()])
}

/** A finished load can start sync, and that sync persists before it settles. */
async function wrapUpLightningRail(): Promise<void> {
  await awaitLightningLoadQuiescence()
  await awaitLightningSyncQuiescence()
  await awaitLightningSaveQuiescence()
}

async function settleRailWrapUps(railWrapUps: Array<Promise<void>>): Promise<void> {
  const settled = await Promise.allSettled(railWrapUps)
  throwFirstRailWrapUpFailure(settled)
}

function throwFirstRailWrapUpFailure(settled: Array<PromiseSettledResult<void>>): void {
  const failedRail = settled.find((result) => result.status === 'rejected')
  if (failedRail?.status === 'rejected') {
    throw failedRail.reason
  }
}
