import { describe, expect, it } from 'vitest'
import {
  ARKADE_OFFBOARD_ESTIMATE_ERROR_INSUFFICIENT_COOPERATIVE_INPUTS,
  arkadeCooperativeExitSpendableSats,
  formatOffboardEstimateError,
  isOffboardInsufficientFundsError,
  isSignerRotationCooperativeExitBlocked,
} from '@/lib/arkade/arkade-offboard'

describe('arkade-cooperative-exit', () => {
  it('blocks cooperative exit when signer rotation is expired', () => {
    expect(
      isSignerRotationCooperativeExitBlocked({
        previousSignerPkHex: 'aa',
        deprecatedStatus: 'expired',
        cutoffUnix: 1,
      }),
    ).toBe(true)
    expect(
      isSignerRotationCooperativeExitBlocked({
        previousSignerPkHex: 'aa',
        deprecatedStatus: 'migratable',
        cutoffUnix: 1,
      }),
    ).toBe(false)
  })

  it('detects insufficient cooperative inputs from structured estimate error code', () => {
    const estimate = {
      estimateErrorCode: ARKADE_OFFBOARD_ESTIMATE_ERROR_INSUFFICIENT_COOPERATIVE_INPUTS,
      estimateError: 'cannot afford to send 0.00050000 BTC, only have 0 BTC',
    }
    expect(isOffboardInsufficientFundsError(estimate)).toBe(true)
    expect(formatOffboardEstimateError(estimate)).toMatch(/unilateral exit/i)
  })

  it('passes through unrelated fee estimate errors', () => {
    const estimate = {
      estimateError: 'failed to convert between types: missing fee',
    }
    expect(isOffboardInsufficientFundsError(estimate)).toBe(false)
    expect(formatOffboardEstimateError(estimate)).toBe(estimate.estimateError)
  })

  it('cooperative exit spendable is zero when fee estimate reports insufficient inputs', () => {
    const balance = { confirmedSats: 50_000, offchainSpendableSats: 0, totalSats: 50_000 }
    expect(
      arkadeCooperativeExitSpendableSats(balance, {
        estimateErrorCode: ARKADE_OFFBOARD_ESTIMATE_ERROR_INSUFFICIENT_COOPERATIVE_INPUTS,
      }),
    ).toBe(0)
  })

  it('cooperative exit spendable uses offchain bucket not bumper-inclusive confirmed', () => {
    const balance = {
      confirmedSats: 50_000,
      offchainSpendableSats: 0,
      totalSats: 50_000,
      pendingRecoveryDueToExpiredSignerSats: 50_000,
    }
    expect(arkadeCooperativeExitSpendableSats(balance, null)).toBe(0)
  })
})
