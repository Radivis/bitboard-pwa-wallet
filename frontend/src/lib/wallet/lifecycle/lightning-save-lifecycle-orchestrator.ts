import { applyLightningConnectionCommand } from '@/lib/lightning/lightning-wallet-secrets'
import { useLightningStore } from '@/stores/lightningStore'
import { batchApplyNwcSnapshotPatches } from '@/lib/lightning/lightning-wallet-snapshot-persistence'
import {
  invalidateLightningDashboardQueries,
  invalidateLightningSyncMetadataQueries,
} from '@/lib/lightning/lightning-dashboard-sync'
import type {
  LightningSaveConnectionsParams,
  LightningSaveLifecycleSnapshot,
  LightningSaveParams,
  LightningSaveSnapshotPatchesParams,
} from '@/lib/wallet/lifecycle/lightning-save-lifecycle-types'
import type { LightningRailScope } from '@/lib/wallet/lifecycle/lightning-rail-types'
import { lightningRailScopeKey } from '@/lib/wallet/lifecycle/lightning-rail-types'
import {
  createSaveBlockingLockErrorClass,
  createSaveLifecycleOrchestrator,
} from '@/lib/wallet/lifecycle/save-lifecycle-orchestrator-factory'

export type {
  LightningSaveLifecycleSnapshot,
  LightningSaveParams,
  LightningSaveConnectionsParams,
  LightningSaveSnapshotPatchesParams,
  LightningSaveKind,
} from '@/lib/wallet/lifecycle/lightning-save-lifecycle-types'

export const LightningSaveBlockingLockError = createSaveBlockingLockErrorClass(
  'LightningSaveBlockingLockError',
  'Lightning save-error blocks lock until retry or forced lock',
)

function railScopeFromParams(
  params: Pick<LightningSaveParams, 'walletId' | 'networkMode'>,
): LightningRailScope {
  return {
    walletId: params.walletId,
    networkMode: params.networkMode,
  }
}

let nextConnectionSaveSequence = 0

function saveKeyFromParams(params: LightningSaveParams): string {
  const railSaveKey = `${lightningRailScopeKey(params)}:${params.saveKind}`
  return params.saveKind === 'connections'
    ? `${railSaveKey}:${params.connectionSaveSequence}`
    : railSaveKey
}

async function runSaveBody(params: LightningSaveParams): Promise<void> {
  if (params.saveKind === 'connections') {
    const writtenConnections = await applyLightningConnectionCommand({
      walletId: params.walletId,
      command: params.command,
    })
    useLightningStore.getState().replaceConnectionsForWallet(params.walletId, writtenConnections)
    return
  }

  if (params.patches.length === 0) {
    return
  }

  await batchApplyNwcSnapshotPatches({
    walletId: params.walletId,
    patches: params.patches,
  })
  if (params.refreshDashboardQueriesAfterSave) {
    invalidateLightningDashboardQueries()
  } else {
    invalidateLightningSyncMetadataQueries()
  }
}

const lightningSaveLifecycle = createSaveLifecycleOrchestrator<
  LightningSaveParams,
  LightningSaveLifecycleSnapshot,
  LightningRailScope
>({
  blockingLockErrorClass: LightningSaveBlockingLockError,
  saveKey: saveKeyFromParams,
  scopeFromParams: railScopeFromParams,
  runSaveBody,
  notConfiguredSnapshot: {
    savePhase: 'not-configured',
    errorMessage: null,
    railScope: null,
  },
  notSavingSnapshot: (railScope) => ({
    savePhase: 'not-saving',
    errorMessage: null,
    railScope,
  }),
  savingSnapshot: (railScope) => ({
    savePhase: 'saving',
    errorMessage: null,
    railScope,
  }),
  saveErrorSnapshot: (railScope, userFacingErrorMessage) => ({
    savePhase: 'save-error',
    errorMessage: userFacingErrorMessage,
    railScope,
  }),
  scopeFromSnapshot: (saveSnapshot) => saveSnapshot.railScope,
  saveFailureLogLabel: 'Lightning save failed',
  retrySaveErrorMessage: 'No Lightning save to retry',
})

export const getLightningSaveLifecycleSnapshot = lightningSaveLifecycle.getSaveLifecycleSnapshot
export const subscribeLightningSaveLifecycle = lightningSaveLifecycle.subscribeSaveLifecycle
export const isLightningSaveBlockingLock = lightningSaveLifecycle.isSaveBlockingLock
export const acknowledgeLightningSaveErrorForForcedLock =
  lightningSaveLifecycle.acknowledgeSaveErrorForForcedLock
export const configureLightningSaveForLoadedRail =
  lightningSaveLifecycle.configureSaveForLoadedRail
export const syncLightningSaveLifecycleWithLockPhase =
  lightningSaveLifecycle.syncSaveLifecycleWithLockPhase
export const orchestrateLightningSave = lightningSaveLifecycle.orchestrateSave

/**
 * The lifecycle tracker holds only the latest save. Connection commands have their own
 * keys and can overlap, so each one is also kept here until it settles.
 */
const inFlightConnectionSaves = new Set<Promise<void>>()

function trackConnectionSave(save: Promise<void>): Promise<void> {
  inFlightConnectionSaves.add(save)
  void save
    .catch(() => undefined)
    .finally(() => {
      inFlightConnectionSaves.delete(save)
    })
  return save
}

export async function awaitLightningSaveQuiescence(): Promise<void> {
  await Promise.allSettled([...inFlightConnectionSaves])
  await lightningSaveLifecycle.awaitSaveQuiescence()
}

export function orchestrateLightningRetrySave(): Promise<void> {
  return trackConnectionSave(lightningSaveLifecycle.orchestrateRetrySave())
}

export function resetLightningSaveLifecycleStateForTests(): void {
  inFlightConnectionSaves.clear()
  lightningSaveLifecycle.resetSaveLifecycleStateForTests()
}

export function orchestrateLightningSaveConnections(
  params: LightningSaveConnectionsParams,
): Promise<void> {
  nextConnectionSaveSequence += 1
  return trackConnectionSave(
    orchestrateLightningSave({
      ...params,
      saveKind: 'connections',
      connectionSaveSequence: nextConnectionSaveSequence,
    }),
  )
}

export async function orchestrateLightningSaveSnapshotPatches(
  params: LightningSaveSnapshotPatchesParams,
): Promise<void> {
  return orchestrateLightningSave({ ...params, saveKind: 'snapshotPatches' })
}
