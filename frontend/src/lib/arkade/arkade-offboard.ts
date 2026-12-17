import type {
  ArkadeBalanceInfo,
  ArkadeOffboardFeeEstimate,
  ArkadeOffboardEstimateErrorCode,
  ArkadeSignerMigrationHint,
} from '@/workers/arkade-api'
import { arkadeOffchainSpendableSats } from '@/lib/arkade/arkade-balance-display'

export const ARKADE_OFFBOARD_ESTIMATE_ERROR_INSUFFICIENT_COOPERATIVE_INPUTS =
  'insufficient_cooperative_inputs' satisfies ArkadeOffboardEstimateErrorCode

/** Cooperative Arkade exit is unavailable after operator signer rotation cutoff. */
export function isSignerRotationCooperativeExitBlocked(
  hint: ArkadeSignerMigrationHint | null | undefined,
): boolean {
  return hint?.deprecatedStatus === 'expired'
}

/** Fee estimator reports zero batch-settleable cooperative inputs. */
export function isOffboardInsufficientFundsError(
  estimate: Pick<ArkadeOffboardFeeEstimate, 'estimateErrorCode'>,
): boolean {
  return (
    estimate.estimateErrorCode ===
    ARKADE_OFFBOARD_ESTIMATE_ERROR_INSUFFICIENT_COOPERATIVE_INPUTS
  )
}

export function formatOffboardEstimateError(
  estimate: Pick<ArkadeOffboardFeeEstimate, 'estimateError' | 'estimateErrorCode'>,
): string {
  if (isOffboardInsufficientFundsError(estimate)) {
    return 'No cooperatively spendable Arkade balance is available for this offboard. After operator signer rotation cutoff, use unilateral exit for affected VTXOs.'
  }
  return estimate.estimateError ?? ''
}

export function arkadeHasPendingRecoveryDueToExpiredSignerBalance(
  balance: ArkadeBalanceInfo,
): boolean {
  return (balance.pendingRecoveryDueToExpiredSignerSats ?? 0) > 0
}

/** Batch-settleable amount available for cooperative exit (aligned with fee estimator when loaded). */
export function arkadeCooperativeExitSpendableSats(
  balance: ArkadeBalanceInfo,
  feeEstimate?: Pick<ArkadeOffboardFeeEstimate, 'estimateErrorCode'> | null,
): number {
  if (feeEstimate != null && isOffboardInsufficientFundsError(feeEstimate)) {
    return 0
  }
  return arkadeOffchainSpendableSats(balance)
}
