import { toast } from 'sonner'
import { resetPendingBatchIntentSessionTracking } from '@/lib/arkade/arkade-pending-batch-intent'
import { shouldDeferPersistedUnilateralExitHydrate } from '@/lib/arkade/unilateral-exit-job-reconcile'
import { unilateralExitActorWorkHasSettled } from '@/lib/arkade/unilateral-exit-broadcast'
import type { SendFeePresetLabel } from '@/lib/esplora/esplora-fee-estimates'
import { getArkadeLoadLifecycleSnapshot } from '@/lib/wallet/lifecycle/arkade-load-lifecycle-orchestrator'
import { getArkadeSyncLifecycleSnapshot } from '@/lib/wallet/lifecycle/arkade-sync-lifecycle-orchestrator'
import { useUnilateralExitAutomationPrefsStore } from '@/lib/wallet/lifecycle/unilateral-exit-automation-prefs-persistence'
import type { UnilateralExitAutomationPausedReason } from '@/lib/wallet/lifecycle/unilateral-exit-automation-types'
import {
  clearUnilateralExitFrontendMemoryForScope,
  hydrateUnilateralExitFrontendPersistenceFromSdk,
} from '@/lib/wallet/lifecycle/unilateral-exit-frontend-sdk-persistence'
import { getPersistedUnilateralExitJob } from '@/lib/wallet/lifecycle/unilateral-exit-lifecycle-persistence'
import { arkadeWalletScopesEqual, type ArkadeWalletScope } from '@/lib/arkade/arkade-session-scope'
import { useUnilateralExitControlStore } from '@/stores/unilateralExitControlStore'
import type {
  UnilateralExitProceedStepParams,
  UnilateralExitStartParams,
} from '@/lib/wallet/lifecycle/unilateral-exit-lifecycle-types'
import { persistedUnilateralExitJobExists } from '@/lib/wallet/lifecycle/unilateral-exit-lifecycle-types'
import { resolveUnilateralExitJobOutpoints } from '@/lib/wallet/lifecycle/unilateral-exit-job-scope'
import { unilateralExitMachineActors } from '@/lib/wallet/lifecycle/unilateral-exit/unilateral-exit.actors'
import { invalidateUnilateralExitQueries } from '@/lib/wallet/lifecycle/unilateral-exit/unilateral-exit-query-cache'
import type { UnilateralExitMachineEvent } from '@/lib/wallet/lifecycle/unilateral-exit/unilateral-exit-machine-types'
import { unilateralExitMachine } from '@/lib/wallet/lifecycle/unilateral-exit/unilateral-exit.machine'
import type { UnilateralExitActorSnapshot } from '@/lib/wallet/lifecycle/unilateral-exit/unilateral-exit-machine-types'
import {
  UNILATERAL_EXIT_MACHINE_STATE,
} from '@/lib/wallet/lifecycle/unilateral-exit/unilateral-exit-machine-types'
import {
  toUnilateralExitActorSnapshot,
  unilateralExitSnapshotIsInAnyState,
  unilateralExitSnapshotIsInState,
  unilateralExitSnapshotIsProceeding,
} from '@/lib/wallet/lifecycle/unilateral-exit/unilateral-exit-snapshot'
import type { LockLifecyclePhase } from '@/lib/wallet/lifecycle/lock-lifecycle-types'
import { shouldSkipRailLifecycleResetForLockPhase } from '@/lib/wallet/lifecycle/rail-lifecycle-lock-phase'
import { UNILATERAL_EXIT_AUTOMATION_WAIT_POLL_MS_REGTEST } from '@/lib/arkade/arkade-query-timings'
import type { ArkadeVtxoOutpoint } from '@/workers/arkade-api'
import { arkadeVtxoOutpointListsEqual, sortArkadeVtxoOutpoints } from '@/workers/arkade-api'
import { createActor, waitFor } from 'xstate'
import type { AnyActorRef, Subscription } from 'xstate'
import {
  isVtxoExitChildId,
  vtxoExitOutpointKey,
  type VtxoExitChildSnapshotMap,
  type VtxoExitChildView,
  type VtxoExitMachineContext,
} from '@/lib/wallet/lifecycle/unilateral-exit/vtxo-exit-machine-types'
import {
  vtxoExitPhaseFromMachineState,
  vtxoExitSnapshotState,
} from '@/lib/wallet/lifecycle/unilateral-exit/vtxo-exit.machine'
import {
  hydrateVtxoExitChildrenFromWasm,
  registerVtxoExitHydrateSender,
} from '@/lib/wallet/lifecycle/unilateral-exit/unilateral-exit-vtxo-hydrate'
import {
  settleOutcomeFromSnapshot,
  type UnilateralExitSettleOutcome,
} from '@/lib/wallet/lifecycle/unilateral-exit/unilateral-exit-settle'

export { hydrateVtxoExitChildrenFromWasm }

type ActorListener = (snapshot: UnilateralExitActorSnapshot) => void

let actor = createUnilateralExitActor()
const listeners = new Set<ActorListener>()
let lastPausedReason: UnilateralExitAutomationPausedReason | null = null

function createUnilateralExitActor() {
  const newActor = createActor(
    unilateralExitMachine.provide({
      actors: unilateralExitMachineActors,
    }),
    {
      input: { pollDelayMs: UNILATERAL_EXIT_AUTOMATION_WAIT_POLL_MS_REGTEST },
    },
  )
  newActor.start()
  return newActor
}

function pauseReasonToastMessage(
  pausedReason: UnilateralExitAutomationPausedReason,
  lastErrorMessage?: string | null,
): string {
  switch (pausedReason) {
    case 'feeCapExceeded':
      return 'Automatic unilateral exit paused: Live fee rate exceeds your maximum.'
    case 'bumperInsufficient':
      return 'Automatic unilateral exit paused: Insufficient bumper balance.'
    case 'userDisabled':
      return 'Automatic unilateral exit disabled.'
    case 'error':
      return lastErrorMessage ?? 'Automatic unilateral exit paused due to an error.'
  }
}

function notifyListeners(): void {
  const snapshot = getUnilateralExitActorSnapshot()
  for (const listener of listeners) {
    listener(snapshot)
  }
}

function handleActorTransition(snapshot: UnilateralExitActorSnapshot): void {
  const pausedReason = snapshot.context.pausedReason
  if (
    unilateralExitSnapshotIsInState(snapshot, UNILATERAL_EXIT_MACHINE_STATE.paused) &&
    pausedReason != null &&
    pausedReason !== 'userDisabled' &&
    pausedReason !== lastPausedReason
  ) {
    toast.error(
      pauseReasonToastMessage(pausedReason, snapshot.context.lastErrorMessage),
    )
  }
  lastPausedReason = pausedReason
}

function startActorSubscription(): void {
  actor.subscribe((snapshot) => {
    handleActorTransition(toUnilateralExitActorSnapshot(snapshot))
    notifyListeners()
  })
}

startActorSubscription()

export function getUnilateralExitActorSnapshot(): UnilateralExitActorSnapshot {
  return toUnilateralExitActorSnapshot(actor.getSnapshot())
}

export function subscribeUnilateralExitActor(listener: ActorListener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getVtxoExitChildSnapshotMap(): VtxoExitChildSnapshotMap {
  const children = actor.getSnapshot().children as Record<string, AnyActorRef | undefined>
  const map: VtxoExitChildSnapshotMap = {}
  for (const [childId, child] of Object.entries(children)) {
    if (!isVtxoExitChildId(childId) || child == null) {
      continue
    }
    const childSnapshot = child.getSnapshot()
    const machineState = vtxoExitSnapshotState(childSnapshot.value)
    const context = childSnapshot.context as VtxoExitMachineContext
    const phase = vtxoExitPhaseFromMachineState(machineState)
    if (phase == null) {
      continue
    }
    const view: VtxoExitChildView = {
      childId,
      txid: context.txid,
      vout: context.vout,
      phase,
      machineState,
    }
    map[vtxoExitOutpointKey(context.txid, context.vout)] = view
  }
  return map
}

export function vtxoExitChildSnapshotMapEqual(
  previous: VtxoExitChildSnapshotMap,
  next: VtxoExitChildSnapshotMap,
): boolean {
  const previousKeys = Object.keys(previous)
  const nextKeys = Object.keys(next)
  if (previousKeys.length !== nextKeys.length) {
    return false
  }
  return previousKeys.every((key) => {
    const previousView = previous[key]
    const nextView = next[key]
    return (
      previousView != null &&
      nextView != null &&
      previousView.phase === nextView.phase &&
      previousView.machineState === nextView.machineState &&
      previousView.childId === nextView.childId
    )
  })
}

export function subscribeVtxoExitChildren(listener: () => void): () => void {
  const childSubscriptions = new Map<string, Subscription>()

  function resyncChildSubscriptions(): void {
    const children = actor.getSnapshot().children as Record<string, AnyActorRef | undefined>
    const childIds = Object.keys(children).filter(isVtxoExitChildId)
    for (const childId of [...childSubscriptions.keys()]) {
      if (!childIds.includes(childId)) {
        childSubscriptions.get(childId)?.unsubscribe()
        childSubscriptions.delete(childId)
      }
    }
    for (const childId of childIds) {
      if (childSubscriptions.has(childId)) {
        continue
      }
      const child = children[childId]
      if (child == null) {
        continue
      }
      childSubscriptions.set(
        childId,
        child.subscribe(() => {
          listener()
        }),
      )
    }
  }

  const parentSubscription = actor.subscribe(() => {
    resyncChildSubscriptions()
    listener()
  })
  resyncChildSubscriptions()

  return () => {
    parentSubscription.unsubscribe()
    for (const subscription of childSubscriptions.values()) {
      subscription.unsubscribe()
    }
    childSubscriptions.clear()
  }
}

export function sendUnilateralExitEvent(event: UnilateralExitMachineEvent): void {
  actor.send(event)
}

function bindVtxoExitHydrateSender(): void {
  registerVtxoExitHydrateSender((records) => {
    sendUnilateralExitEvent({ type: 'HYDRATE_VTXO_RECORDS', records })
  })
}

bindVtxoExitHydrateSender()

export function resetUnilateralExitForArkadeSessionTeardown(): void {
  resetPendingBatchIntentSessionTracking()
  const snapshot = getUnilateralExitActorSnapshot()
  const scope = snapshot.context.walletScope
  sendUnilateralExitEvent({ type: 'ARKADE_SESSION_RESET' })
  if (scope != null) {
    clearUnilateralExitFrontendMemoryForScope(scope)
  }
  useUnilateralExitControlStore.getState().reset()
}

function resetUnilateralExitActorIfWalletScopeChanged(
  walletScope: ArkadeWalletScope,
): void {
  const current = getUnilateralExitActorSnapshot()
  if (unilateralExitSnapshotIsInState(current, UNILATERAL_EXIT_MACHINE_STATE.notConfigured)) {
    return
  }
  if (arkadeWalletScopesEqual(current.context.walletScope, walletScope)) {
    return
  }
  resetUnilateralExitForArkadeSessionTeardown()
}

export async function configureUnilateralExitForLoadedWallet(
  walletScope: ArkadeWalletScope,
): Promise<void> {
  resetUnilateralExitActorIfWalletScopeChanged(walletScope)
  await hydrateUnilateralExitFrontendPersistenceFromSdk(walletScope)

  const current = getUnilateralExitActorSnapshot()
  if (
    !unilateralExitSnapshotIsInState(current, UNILATERAL_EXIT_MACHINE_STATE.notConfigured) &&
    arkadeWalletScopesEqual(current.context.walletScope, walletScope)
  ) {
    await hydrateVtxoExitChildrenFromWasm()
    return
  }

  sendUnilateralExitEvent({ type: 'WALLET_CONFIGURED', walletScope })
  const prefs = useUnilateralExitAutomationPrefsStore
    .getState()
    .getPrefs(walletScope.walletId, walletScope.networkMode, walletScope.arkadeAccountId)
  sendUnilateralExitEvent({
    type: 'AUTOMATION_PREFS_CHANGED',
    automationEnabled: prefs.enabled,
  })
  await hydrateVtxoExitChildrenFromWasm()
}

function actorAlreadyTrackingHydrateOutpoints(
  snapshot: UnilateralExitActorSnapshot,
  walletScope: ArkadeWalletScope,
  outpoints: ArkadeVtxoOutpoint[],
): boolean {
  const outpointsMatch = arkadeVtxoOutpointListsEqual(snapshot.context.jobOutpoints, outpoints)
  if (!arkadeWalletScopesEqual(snapshot.context.walletScope, walletScope) || !outpointsMatch) {
    return false
  }
  if (
    unilateralExitSnapshotIsInAnyState(snapshot, [
      UNILATERAL_EXIT_MACHINE_STATE.taggingPlan,
      UNILATERAL_EXIT_MACHINE_STATE.checkingProgress,
      UNILATERAL_EXIT_MACHINE_STATE.loadingProgress,
      UNILATERAL_EXIT_MACHINE_STATE.evaluatingPolicy,
      UNILATERAL_EXIT_MACHINE_STATE.proceeding,
      UNILATERAL_EXIT_MACHINE_STATE.ensuringBroadcast,
      UNILATERAL_EXIT_MACHINE_STATE.waitingConfirm,
      UNILATERAL_EXIT_MACHINE_STATE.waitingForParentData,
      UNILATERAL_EXIT_MACHINE_STATE.paused,
      UNILATERAL_EXIT_MACHINE_STATE.error,
    ])
  ) {
    return true
  }
  return (
    unilateralExitSnapshotIsInState(snapshot, UNILATERAL_EXIT_MACHINE_STATE.idle) &&
    snapshot.context.progress != null
  )
}

async function dispatchHydrateOrStart(params: {
  walletScope: ArkadeWalletScope
  outpoints: ArkadeVtxoOutpoint[]
  reconcileInProgressSats: number
  reconcileInProgressOutpoints: ArkadeVtxoOutpoint[]
}): Promise<void> {
  const snapshot = getUnilateralExitActorSnapshot()
  if (actorAlreadyTrackingHydrateOutpoints(snapshot, params.walletScope, params.outpoints)) {
    return
  }

  const prefs = useUnilateralExitAutomationPrefsStore
    .getState()
    .getPrefs(
      params.walletScope.walletId,
      params.walletScope.networkMode,
      params.walletScope.arkadeAccountId,
    )

  sendUnilateralExitEvent({
    type: 'HYDRATE_OR_START',
    walletScope: params.walletScope,
    outpoints: params.outpoints,
    automationEnabled: prefs.enabled,
    resumeAutomation: prefs.enabled,
    reconcileInProgressSats: params.reconcileInProgressSats,
    reconcileInProgressOutpoints: params.reconcileInProgressOutpoints,
  })

  await waitForUnilateralExitActorSettled()
}

export async function hydrateUnilateralExitFromPersistence(params: {
  walletScope: ArkadeWalletScope
  inProgressOutpoints: ArkadeVtxoOutpoint[]
  unilateralExitInProgressSats: number
}): Promise<void> {
  await hydrateUnilateralExitFrontendPersistenceFromSdk(params.walletScope)

  const persisted = getPersistedUnilateralExitJob(params.walletScope)
  if (!persistedUnilateralExitJobExists(persisted)) {
    await hydrateVtxoExitChildrenFromWasm()
    return
  }

  const loadSnapshot = getArkadeLoadLifecycleSnapshot()
  const syncSnapshot = getArkadeSyncLifecycleSnapshot()
  if (
    shouldDeferPersistedUnilateralExitHydrate({
      selectedLeafOutpoints: persisted.selectedLeafOutpoints,
      inProgressOutpoints: params.inProgressOutpoints,
      unilateralExitInProgressSats: params.unilateralExitInProgressSats,
      arkadeLoadPhase: loadSnapshot.loadPhase,
      arkadeSyncPhase: syncSnapshot.syncPhase,
    })
  ) {
    await hydrateVtxoExitChildrenFromWasm()
    return
  }

  await dispatchHydrateOrStart({
    walletScope: params.walletScope,
    outpoints: persisted.selectedLeafOutpoints,
    reconcileInProgressSats: params.unilateralExitInProgressSats,
    reconcileInProgressOutpoints: params.inProgressOutpoints,
  })
  await hydrateVtxoExitChildrenFromWasm()
}

export function startManualUnilateralExit(
  params: UnilateralExitStartParams,
): UnilateralExitActorSnapshot {
  sendUnilateralExitEvent({
    type: 'START_MANUAL',
    walletScope: params.walletScope,
    outpoints: params.outpoints,
    feeRateSatPerVb: params.feeRateSatPerVb,
  })
  return getUnilateralExitActorSnapshot()
}

export async function startManualUnilateralExitAsync(
  params: UnilateralExitStartParams,
): Promise<UnilateralExitSettleOutcome> {
  startManualUnilateralExit(params)
  return waitForUnilateralExitActorSettled()
}

export function startAutomaticUnilateralExit(params: {
  walletScope: ArkadeWalletScope
  outpoints: ArkadeVtxoOutpoint[]
}): UnilateralExitActorSnapshot {
  sendUnilateralExitEvent({
    type: 'START_AUTOMATIC',
    walletScope: params.walletScope,
    outpoints: params.outpoints,
  })
  return getUnilateralExitActorSnapshot()
}

export async function startAutomaticUnilateralExitAsync(params: {
  walletScope: ArkadeWalletScope
  outpoints: ArkadeVtxoOutpoint[]
}): Promise<UnilateralExitSettleOutcome> {
  startAutomaticUnilateralExit(params)
  return waitForUnilateralExitActorSettled()
}

export async function proceedManualUnilateralExitStep(
  params: UnilateralExitProceedStepParams,
): Promise<UnilateralExitSettleOutcome> {
  sendUnilateralExitEvent({
    type: 'PROCEED_MANUAL',
    feeRateSatPerVb: params.feeRateSatPerVb,
  })
  return waitForUnilateralExitActorSettled()
}

export function clearUnilateralExitJob(): void {
  sendUnilateralExitEvent({ type: 'CLEAR_JOB' })
}

export async function abortUnilateralExitOrchestration(
  scope: ArkadeWalletScope,
  resolvedJobOutpoints?: ArkadeVtxoOutpoint[],
): Promise<void> {
  const snapshot = getUnilateralExitActorSnapshot()
  const persisted = getPersistedUnilateralExitJob(scope)
  const jobOutpoints =
    resolvedJobOutpoints != null && resolvedJobOutpoints.length > 0
      ? sortArkadeVtxoOutpoints(resolvedJobOutpoints)
      : resolveUnilateralExitJobOutpoints({
          lifecycleOutpoints: snapshot.context.jobOutpoints,
          persistedJob: persisted,
        })
  if (jobOutpoints.length === 0) {
    return
  }

  disableAutomaticUnilateralExit(scope)

  void invalidateUnilateralExitQueries(scope, jobOutpoints)

  sendUnilateralExitEvent({
    type: 'ABORT_ORCHESTRATION',
    resolvedJobOutpoints: jobOutpoints,
  })
  await waitForUnilateralExitActorSettled()
  await hydrateVtxoExitChildrenFromWasm()
}

export function enableAutomaticUnilateralExit(
  scope: ArkadeWalletScope,
  defaultMaxFeeRateSatPerVbValue?: number,
): void {
  useUnilateralExitAutomationPrefsStore
    .getState()
    .setEnabled(scope, true, defaultMaxFeeRateSatPerVbValue)
  sendUnilateralExitEvent({ type: 'AUTOMATION_PREFS_CHANGED', automationEnabled: true })
}

export function disableAutomaticUnilateralExit(scope: ArkadeWalletScope): void {
  useUnilateralExitAutomationPrefsStore.getState().setEnabled(scope, false)
  sendUnilateralExitEvent({ type: 'AUTOMATION_PREFS_CHANGED', automationEnabled: false })
}

export function clearAutomaticUnilateralExitPause(scope: ArkadeWalletScope): void {
  sendUnilateralExitEvent({ type: 'RESUME' })
  if (
    useUnilateralExitAutomationPrefsStore
      .getState()
      .getPrefs(scope.walletId, scope.networkMode, scope.arkadeAccountId).enabled
  ) {
    sendUnilateralExitEvent({ type: 'AUTOMATION_PREFS_CHANGED', automationEnabled: true })
  }
}

export function setAutomaticUnilateralExitFeePreset(
  scope: ArkadeWalletScope,
  feePresetLabel: SendFeePresetLabel,
): void {
  useUnilateralExitAutomationPrefsStore.getState().setFeePresetLabel(scope, feePresetLabel)
  clearAutomaticUnilateralExitPause(scope)
}

export function setAutomaticUnilateralExitMaxFeeRate(
  scope: ArkadeWalletScope,
  maxFeeRateSatPerVb: number,
): void {
  useUnilateralExitAutomationPrefsStore.getState().setMaxFeeRateSatPerVb(scope, maxFeeRateSatPerVb)
  clearAutomaticUnilateralExitPause(scope)
}

export function syncUnilateralExitWithLockPhase(lockPhase: LockLifecyclePhase): void {
  const snapshot = getUnilateralExitActorSnapshot()
  const hasInFlightWork = unilateralExitSnapshotIsProceeding(snapshot)
  if (shouldSkipRailLifecycleResetForLockPhase(lockPhase, hasInFlightWork)) {
    return
  }
  resetUnilateralExitForArkadeSessionTeardown()
}

const UNILATERAL_EXIT_ACTOR_SETTLE_TIMEOUT_MS = 120_000

export async function waitForUnilateralExitActorSettled(
  timeoutMs = UNILATERAL_EXIT_ACTOR_SETTLE_TIMEOUT_MS,
): Promise<UnilateralExitSettleOutcome> {
  try {
    await waitFor(
      actor,
      (snapshot) => {
        const actorSnapshot = toUnilateralExitActorSnapshot(snapshot)
        return unilateralExitActorWorkHasSettled({
          machineIsProceeding: unilateralExitSnapshotIsProceeding(actorSnapshot),
          confirmationRefreshInFlight: unilateralExitSnapshotIsInAnyState(actorSnapshot, [
            UNILATERAL_EXIT_MACHINE_STATE.checkingProgress,
            UNILATERAL_EXIT_MACHINE_STATE.loadingProgress,
          ]),
          proceedRequested: actorSnapshot.context.proceedRequested,
          automationEnabled: actorSnapshot.context.automationEnabled,
          progress: actorSnapshot.context.progress,
        })
      },
      { timeout: timeoutMs },
    )
  } catch {
    throw new Error('Unilateral exit actor did not settle in time')
  }
  return settleOutcomeFromSnapshot(getUnilateralExitActorSnapshot())
}

export function resetUnilateralExitActorForTests(): void {
  actor.stop()
  listeners.clear()
  lastPausedReason = null
  useUnilateralExitControlStore.getState().reset()
  actor = createUnilateralExitActor()
  bindVtxoExitHydrateSender()
  startActorSubscription()
}

export async function refreshUnilateralExitProgress(): Promise<UnilateralExitActorSnapshot> {
  const snapshot = getUnilateralExitActorSnapshot()
  const scope = snapshot.context.walletScope
  const persisted = scope != null ? getPersistedUnilateralExitJob(scope) : null
  const outpoints = resolveUnilateralExitJobOutpoints({
    lifecycleOutpoints: snapshot.context.jobOutpoints,
    persistedJob: persisted ?? undefined,
  })
  if (scope == null || outpoints.length === 0) {
    return snapshot
  }
  sendUnilateralExitEvent({
    type: 'HYDRATE_OR_START',
    walletScope: scope,
    outpoints,
    automationEnabled: snapshot.context.automationEnabled,
    resumeAutomation: snapshot.context.automationEnabled,
    reconcileInProgressSats: snapshot.context.reconcileInProgressSats,
    reconcileInProgressOutpoints: snapshot.context.reconcileInProgressOutpoints,
  })
  await waitForUnilateralExitActorSettled()
  return getUnilateralExitActorSnapshot()
}
