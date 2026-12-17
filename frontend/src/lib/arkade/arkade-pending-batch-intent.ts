import type {
  ArkadeBatchJoinResult,
  ArkadePendingBatchIntent,
} from '@/workers/arkade-api'
import {
  ARKADE_BOARDING_STATUS_EMPTY_POLL_MS,
  ARKADE_BOARDING_STATUS_REFETCH_MS,
  ARKADE_PENDING_BATCH_INTENT_POLL_MS,
} from '@/lib/arkade/arkade-query-timings'

/** Keep in sync with `bitcoin-codex-arkade` `constants::BOARDING_REGISTER_INTENT_TTL_SECS`. */
export const BOARDING_REGISTER_INTENT_TTL_SECS = 2 * 60

export const BATCH_JOIN_STATUS_COMPLETED = 'completed'
export const BATCH_JOIN_STATUS_WAITING = 'waiting_for_operator'

export const ARKADE_INTENT_KINDS = [
  'board',
  'recover',
  'renew',
  'offboard',
  'migrate',
] as const

export type ArkadeIntentKind = (typeof ARKADE_INTENT_KINDS)[number]

export const ARKADE_INTENT_LIFECYCLE_PHASES = {
  submission: 'submission',
  processing: 'processing',
  timedOut: 'timed_out',
  reregisterHold: 'reregister_hold',
  succeeded: 'succeeded',
} as const

export type ArkadeIntentLifecyclePhase =
  (typeof ARKADE_INTENT_LIFECYCLE_PHASES)[keyof typeof ARKADE_INTENT_LIFECYCLE_PHASES]

export type ArkadePendingIntentPhase = Extract<
  ArkadeIntentLifecyclePhase,
  'processing' | 'timed_out' | 'reregister_hold'
>

/** Same copy as `BOARDING_REREGISTER_WHILE_INTENT_LIVE` in bitcoin-codex-arkade. */
export const BOARDING_REREGISTER_HOLD_MESSAGE =
  'A boarding intent for this output may still be in the operator\'s current round. Registering again can fail that round with "not enough intent confirmations". Wait for this round to finish, then settle again.'

const cancelledPendingIntentKeys = new Set<string>()
const inFlightRegisteredIntentKeys = new Set<string>()
const settledByMutationIntentKeys = new Set<string>()

export function isBatchJoinWaiting(
  result: ArkadeBatchJoinResult,
): boolean {
  return result.status === BATCH_JOIN_STATUS_WAITING
}

export function isBatchJoinCompleted(
  result: ArkadeBatchJoinResult,
): boolean {
  return result.status === BATCH_JOIN_STATUS_COMPLETED
}

export function pendingBatchIntentKindLabel(kind: string): string {
  switch (kind) {
    case 'board':
      return 'boarding'
    case 'recover':
      return 'VTXO recovery'
    case 'renew':
      return 'VTXO renewal'
    case 'offboard':
      return 'offboard'
    case 'migrate':
      return 'signer migration'
    default:
      return 'batch settle'
  }
}

export function pendingBatchIntentFromSources(
  boardingIntents: ArkadePendingBatchIntent[] | undefined,
  balanceIntents: ArkadePendingBatchIntent[] | undefined,
): ArkadePendingBatchIntent[] {
  const boarding = boardingIntents ?? []
  const balance = balanceIntents ?? []
  if (boarding.length === 0) {
    return balance
  }
  if (balance.length === 0) {
    return boarding
  }
  const byKey = new Map<string, ArkadePendingBatchIntent>()
  for (const intent of balance) {
    byKey.set(pendingBatchIntentKey(intent), intent)
  }
  for (const intent of boarding) {
    byKey.set(pendingBatchIntentKey(intent), intent)
  }
  return [...byKey.values()]
}

export function pendingBatchIntentKey(intent: ArkadePendingBatchIntent): string {
  return [
    ...intent.onchainOutpoints.map((item) => `o:${item.txid}:${item.vout}`),
    ...intent.vtxoOutpoints.map((item) => `v:${item.txid}:${item.vout}`),
  ]
    .sort()
    .join('|')
}

export function hasPendingBatchIntent(
  pendingIntents: ArkadePendingBatchIntent[],
): boolean {
  return pendingIntents.length > 0
}

export function pendingIntentBlocksBoardingSettle(
  intent: ArkadePendingBatchIntent,
): boolean {
  return (
    intent.onchainOutpoints.length > 0 &&
    intent.lifecyclePhase !== ARKADE_INTENT_LIFECYCLE_PHASES.reregisterHold
  )
}

export function pendingOverlapsOnchain(
  pendingIntents: ArkadePendingBatchIntent[],
): boolean {
  return pendingIntents.some(pendingIntentBlocksBoardingSettle)
}

export function hasPendingKind(
  pendingIntents: ArkadePendingBatchIntent[],
  kind: string,
): boolean {
  return pendingIntents.some((intent) => intent.kind === kind)
}

export function pendingIntentBannerPhase(
  intent: ArkadePendingBatchIntent,
): ArkadePendingIntentPhase {
  if (intent.lifecyclePhase === ARKADE_INTENT_LIFECYCLE_PHASES.reregisterHold) {
    return ARKADE_INTENT_LIFECYCLE_PHASES.reregisterHold
  }
  if (intent.lifecyclePhase === ARKADE_INTENT_LIFECYCLE_PHASES.processing) {
    return ARKADE_INTENT_LIFECYCLE_PHASES.processing
  }
  return ARKADE_INTENT_LIFECYCLE_PHASES.timedOut
}

export function isIntentSubmitPhase(options: {
  mutationPending: boolean
  pendingForAction: boolean
}): boolean {
  return options.mutationPending && !options.pendingForAction
}

export function isBoardingOnlyPendingIntent(intent: ArkadePendingBatchIntent): boolean {
  return intent.onchainOutpoints.length > 0 && intent.vtxoOutpoints.length === 0
}

export function pendingIntentAllowsCancel(intent: ArkadePendingBatchIntent): boolean {
  return !isBoardingOnlyPendingIntent(intent)
}

export function pendingIntentShowsRetry(intent: ArkadePendingBatchIntent): boolean {
  if (!isBoardingOnlyPendingIntent(intent)) {
    return true
  }
  const phase = pendingIntentBannerPhase(intent)
  return (
    phase === ARKADE_INTENT_LIFECYCLE_PHASES.timedOut ||
    phase === ARKADE_INTENT_LIFECYCLE_PHASES.reregisterHold
  )
}

export function boardingRetryCooldownRemainingSeconds(
  intent: ArkadePendingBatchIntent,
  nowUnixSeconds: number = Math.floor(Date.now() / 1000),
): number {
  if (!isBoardingOnlyPendingIntent(intent) || intent.intentId == null) {
    return 0
  }
  const elapsed = nowUnixSeconds - intent.registeredAt
  return Math.max(0, BOARDING_REGISTER_INTENT_TTL_SECS - elapsed)
}

export function pendingIntentRetryButtonLabel(
  intent: ArkadePendingBatchIntent,
  nowUnixSeconds: number = Math.floor(Date.now() / 1000),
): string {
  const remainingSeconds = boardingRetryCooldownRemainingSeconds(intent, nowUnixSeconds)
  if (remainingSeconds <= 0) {
    return 'Retry'
  }
  const minutes = Math.floor(remainingSeconds / 60)
  const seconds = remainingSeconds % 60
  return `Retry in ${minutes}:${seconds.toString().padStart(2, '0')}`
}

export function pendingIntentAllowsRetry(
  intent: ArkadePendingBatchIntent,
  nowUnixSeconds: number = Math.floor(Date.now() / 1000),
): boolean {
  if (!isBoardingOnlyPendingIntent(intent)) {
    return true
  }
  if (pendingIntentBannerPhase(intent) === ARKADE_INTENT_LIFECYCLE_PHASES.reregisterHold) {
    return false
  }
  if (pendingIntentBannerPhase(intent) !== ARKADE_INTENT_LIFECYCLE_PHASES.timedOut) {
    return false
  }
  return boardingRetryCooldownRemainingSeconds(intent, nowUnixSeconds) === 0
}

export function pendingBatchIntentProcessingMessage(kind: string): string {
  return `The Arkade server is processing your ${pendingBatchIntentKindLabel(kind)}.`
}

export function pendingBatchIntentWaitingMessage(kind: string): string {
  return `Your ${pendingBatchIntentKindLabel(kind)} is registered. Waiting for the Arkade operator to include it in a batch.`
}

export function pendingBatchIntentTimedOutMessage(kind: string): string {
  return `Your ${pendingBatchIntentKindLabel(kind)} is still registered, but the batch round timed out before it completed.`
}

export function pendingBatchIntentReregisterHoldMessage(): string {
  return BOARDING_REREGISTER_HOLD_MESSAGE
}

export function pendingBatchIntentDurationHint(): string {
  const minutes = BOARDING_REGISTER_INTENT_TTL_SECS / 60
  return `This process may take about ${minutes} minutes to complete.`
}

export function pendingBatchIntentDestinationAddress(
  intent: Pick<ArkadePendingBatchIntent, 'destinationAddress'>,
): string | null {
  const destination = intent.destinationAddress?.trim()
  if (!destination) {
    return null
  }
  return destination
}

export function pendingBatchIntentSucceededMessage(kind: string): string {
  switch (kind) {
    case 'board':
      return 'Boarding settlement completed'
    case 'recover':
      return 'Recoverable VTXOs settled'
    case 'renew':
      return 'VTXOs renewed'
    case 'offboard':
      return 'Offboard completed'
    case 'migrate':
      return 'Signer migration batch completed'
    default:
      return 'Arkade batch intent completed'
  }
}

export function pendingBatchIntentCancelledMessage(): string {
  return 'Intent cancelled'
}

export function markPendingBatchIntentCancelled(intent: ArkadePendingBatchIntent): void {
  cancelledPendingIntentKeys.add(pendingBatchIntentKey(intent))
}

export function consumePendingBatchIntentCancelled(intentKey: string): boolean {
  if (!cancelledPendingIntentKeys.has(intentKey)) {
    return false
  }
  cancelledPendingIntentKeys.delete(intentKey)
  return true
}

export function rememberInFlightRegisteredIntent(intent: ArkadePendingBatchIntent): void {
  inFlightRegisteredIntentKeys.add(pendingBatchIntentKey(intent))
}

export function settleInFlightRegisteredIntents(): void {
  for (const intentKey of inFlightRegisteredIntentKeys) {
    settledByMutationIntentKeys.add(intentKey)
  }
  inFlightRegisteredIntentKeys.clear()
}

export function abandonInFlightRegisteredIntents(): void {
  inFlightRegisteredIntentKeys.clear()
}

export function consumePendingBatchIntentSettledByMutation(intentKey: string): boolean {
  if (!settledByMutationIntentKeys.has(intentKey)) {
    return false
  }
  settledByMutationIntentKeys.delete(intentKey)
  return true
}

export function hasInFlightRegisteredIntent(): boolean {
  return inFlightRegisteredIntentKeys.size > 0
}

export function resetPendingBatchIntentSessionTracking(): void {
  cancelledPendingIntentKeys.clear()
  inFlightRegisteredIntentKeys.clear()
  settledByMutationIntentKeys.clear()
}

export function clearedPendingBatchIntents(
  previousIntents: ArkadePendingBatchIntent[],
  currentIntents: ArkadePendingBatchIntent[],
): ArkadePendingBatchIntent[] {
  const currentKeys = new Set(currentIntents.map(pendingBatchIntentKey))
  return previousIntents.filter(
    (intent) => !currentKeys.has(pendingBatchIntentKey(intent)),
  )
}

export type PendingIntentDisappearanceToast =
  | { type: 'cancelled' }
  | { type: 'succeeded'; kind: string }
  | { type: 'silent' }

export function classifyPendingIntentDisappearance(options: {
  previousIntent: ArkadePendingBatchIntent
  cancelled: boolean
  settledByMutation: boolean
  boardingExpiredSats: number
  operatorFinalized: boolean
}): PendingIntentDisappearanceToast {
  if (options.cancelled) {
    return { type: 'cancelled' }
  }
  if (options.settledByMutation) {
    return { type: 'silent' }
  }
  if (options.previousIntent.kind === 'board' && options.boardingExpiredSats > 0) {
    return { type: 'silent' }
  }
  if (!options.operatorFinalized) {
    return { type: 'silent' }
  }
  return { type: 'succeeded', kind: options.previousIntent.kind }
}

export function arkadeRefetchIntervalWithPendingBatchIntent(
  hasPendingIntent: boolean,
  periodicInterval: number | false,
): number | false {
  if (hasPendingIntent) {
    return ARKADE_PENDING_BATCH_INTENT_POLL_MS
  }
  return periodicInterval
}

export function boardingStatusHasNoDetectedUtxos(status: {
  spendableSats: number
  pendingSats: number
  expiredSats: number
} | undefined): boolean {
  if (status == null) {
    return true
  }
  return status.spendableSats === 0 && status.pendingSats === 0 && status.expiredSats === 0
}

/**
 * Pending intents stay on the short intent poll. An open board page polls quickly
 * until a boarding UTXO is confirmed: a 30s interval after a mempool sighting would
 * miss arkd's wall-clock cooperative window. Confirmed status uses the background interval.
 */
export function boardingStatusRefetchIntervalMs(options: {
  hasPendingIntent: boolean
  pollWhileEmpty: boolean
  hasNoDetectedUtxos: boolean
  hasUnconfirmedBoardingUtxo?: boolean
}): number {
  if (options.hasPendingIntent) {
    return ARKADE_PENDING_BATCH_INTENT_POLL_MS
  }
  const waitingForConfirmation =
    options.pollWhileEmpty &&
    (options.hasNoDetectedUtxos || options.hasUnconfirmedBoardingUtxo === true)
  if (waitingForConfirmation) {
    return ARKADE_BOARDING_STATUS_EMPTY_POLL_MS
  }
  return ARKADE_BOARDING_STATUS_REFETCH_MS
}
