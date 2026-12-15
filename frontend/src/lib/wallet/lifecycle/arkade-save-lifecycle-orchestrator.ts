import { useWalletStore } from '@/stores/walletStore'
import { awaitInFlightWalletSecretsWrites } from '@/db/wallet-secrets-write-tracker'
import { saveLastSuccessfulOperatorSyncAtEncrypted } from '@/lib/arkade/arkade-encrypted-persistence-manager'
import { invalidateArkadeDashboardQueries } from '@/lib/arkade/arkade-dashboard-sync'
import { awaitUnlessAborted } from '@/lib/shared/await-unless-aborted'
import type {
  ArkadeSaveLifecycleSnapshot,
  ArkadeSaveParams,
} from '@/lib/wallet/lifecycle/arkade-save-lifecycle-types'
import type { ArkadeRailScope } from '@/lib/wallet/lifecycle/arkade-rail-types'
import { arkadeRailScopeKey } from '@/lib/wallet/lifecycle/arkade-rail-types'
import {
  createSaveBlockingLockErrorClass,
  createSaveLifecycleOrchestrator,
} from '@/lib/wallet/lifecycle/save-lifecycle-orchestrator-factory'

export type { ArkadeSaveLifecycleSnapshot, ArkadeSaveParams } from '@/lib/wallet/lifecycle/arkade-save-lifecycle-types'

export const ArkadeSaveBlockingLockError = createSaveBlockingLockErrorClass(
  'ArkadeSaveBlockingLockError',
  'Arkade save-error blocks lock until retry or forced lock',
)

function railScopeFromParams(params: ArkadeSaveParams): ArkadeRailScope {
  return {
    walletId: params.walletId,
    networkMode: params.networkMode,
    arkadeAccountId: params.arkadeAccountId,
  }
}

async function runPersistOperatorSyncMetadata(params: ArkadeSaveParams): Promise<void> {
  const teardownSignal = params.teardownSignal
  if (teardownSignal?.aborted) return

  const now = new Date().toISOString()
  const persistMetadata = saveLastSuccessfulOperatorSyncAtEncrypted({
    walletId: params.walletId,
    arkadeAccountId: params.arkadeAccountId,
    lastSuccessfulOperatorSyncAt: now,
  })
  try {
    if (teardownSignal == null) {
      await persistMetadata
    } else {
      await awaitUnlessAborted(
        persistMetadata,
        teardownSignal,
        () => new Error('Arkade save stopped because the session was torn down'),
      )
    }
  } catch (error) {
    if (teardownSignal?.aborted) return
    throw error
  } finally {
    if (teardownSignal?.aborted) {
      await awaitInFlightWalletSecretsWrites()
    }
  }
  if (teardownSignal?.aborted) return
  useWalletStore.getState().setLastOperatorSyncTime(new Date(now))
  invalidateArkadeDashboardQueries()
}

const arkadeSaveLifecycle = createSaveLifecycleOrchestrator<
  ArkadeSaveParams,
  ArkadeSaveLifecycleSnapshot,
  ArkadeRailScope
>({
  blockingLockErrorClass: ArkadeSaveBlockingLockError,
  saveKey: arkadeRailScopeKey,
  scopeFromParams: railScopeFromParams,
  runSaveBody: runPersistOperatorSyncMetadata,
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
  saveFailureLogLabel: 'Arkade save failed',
  retrySaveErrorMessage: 'No Arkade save to retry',
  retainInFlightWorkOnForceReset: true,
})

export const getArkadeSaveLifecycleSnapshot = arkadeSaveLifecycle.getSaveLifecycleSnapshot
export const subscribeArkadeSaveLifecycle = arkadeSaveLifecycle.subscribeSaveLifecycle
export const isArkadeSaveBlockingLock = arkadeSaveLifecycle.isSaveBlockingLock
export const acknowledgeArkadeSaveErrorForForcedLock =
  arkadeSaveLifecycle.acknowledgeSaveErrorForForcedLock
export const awaitArkadeSaveQuiescence = arkadeSaveLifecycle.awaitSaveQuiescence
export const configureArkadeSaveForLoadedRail = arkadeSaveLifecycle.configureSaveForLoadedRail
export const syncArkadeSaveLifecycleWithLockPhase =
  arkadeSaveLifecycle.syncSaveLifecycleWithLockPhase
export const orchestrateArkadeSave = arkadeSaveLifecycle.orchestrateSave
export const orchestrateArkadeRetrySave = arkadeSaveLifecycle.orchestrateRetrySave
export const resetArkadeSaveLifecycleStateForTests =
  arkadeSaveLifecycle.resetSaveLifecycleStateForTests
export const forceResetArkadeSaveLifecycleForTeardown =
  arkadeSaveLifecycle.forceResetSaveLifecycleForTeardown
