import { describe, expect, it } from 'vitest'
import { settleTimeoutNeedsConfirmationMine } from '@/lib/e2e/unilateral-exit-settle-timeout-mine'

describe('settleTimeoutNeedsConfirmationMine', () => {
  it('mines when the step is waiting for confirmation', () => {
    expect(settleTimeoutNeedsConfirmationMine('waiting', false)).toBe(true)
    expect(settleTimeoutNeedsConfirmationMine('waiting', true)).toBe(true)
  })

  it('mines a relayed step that is not ensuring broadcast', () => {
    expect(settleTimeoutNeedsConfirmationMine('advancing', true)).toBe(true)
  })

  it('does not mine while ensuring broadcast', () => {
    expect(settleTimeoutNeedsConfirmationMine('ensuringBroadcast', true)).toBe(false)
    expect(settleTimeoutNeedsConfirmationMine('ensuringBroadcast', false)).toBe(false)
  })

  it('does not mine an unrelayed step that is not waiting', () => {
    expect(settleTimeoutNeedsConfirmationMine('advancing', false)).toBe(false)
    expect(settleTimeoutNeedsConfirmationMine(null, false)).toBe(false)
  })
})
