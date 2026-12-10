import { abortArkadeSessionForNetworkSwitch } from '@/lib/arkade/arkade-session-service'
import { abortBarkSessionForNetworkSwitch } from '@/lib/bark/bark-session-service'
import { awaitArkadeLoadQuiescence } from '@/lib/wallet/lifecycle/arkade-load-lifecycle-orchestrator'
import { awaitArkadeSaveQuiescence } from '@/lib/wallet/lifecycle/arkade-save-lifecycle-orchestrator'
import { awaitArkadeSyncQuiescence } from '@/lib/wallet/lifecycle/arkade-sync-lifecycle-orchestrator'
import { awaitBarkLoadQuiescence } from '@/lib/wallet/lifecycle/bark-load-lifecycle-orchestrator'
import { awaitBarkSyncQuiescence } from '@/lib/wallet/lifecycle/bark-sync-lifecycle-orchestrator'
import { awaitOnchainLoadQuiescence } from '@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator'
import { awaitOnchainSaveQuiescence } from '@/lib/wallet/lifecycle/onchain-save-lifecycle-orchestrator'

/**
 * On-chain load and save settle before a descriptor wallet is replaced.
 * Address-type switches use this alone. Arkade, Bark, and Lightning stay up.
 * Network switches also leave Lightning up: it is an external NWC wallet,
 * selected by the app network only when sending or receiving.
 */
export async function wrapUpOnchainBeforeDescriptorSwitch(): Promise<void> {
  await wrapUpOnchainRail()
}

/**
 * Finish the network we were on and the network a superseded switch had started
 * loading, before the next descriptor wallet is loaded.
 *
 * The crypto worker stays up. An Esplora scan keeps running in it, and the
 * switch exports that worker's changeset instead of terminating the scan.
 * Arkade and Bark sessions are aborted. Lightning is left running.
 */
export async function wrapUpRailsBeforeNetworkSwitch(): Promise<void> {
  await settleRailWrapUps([
    wrapUpOnchainRail(),
    wrapUpArkadeRail(),
    wrapUpBarkRail(),
  ])
}

async function wrapUpOnchainRail(): Promise<void> {
  // Each call returns a promise. Settling them separately keeps a rejected load
  // from skipping the save, and reports the load error when both fail.
  const [loadResult] = await Promise.allSettled([awaitOnchainLoadQuiescence()])
  const [saveResult] = await Promise.allSettled([awaitOnchainSaveQuiescence()])
  throwFirstRailWrapUpFailure([loadResult, saveResult])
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
