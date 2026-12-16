import { beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from 'sonner'
import {
  reportUnmatchedPendingPayment,
  unfinishedUnmatchedPendingPaymentError,
} from '@/lib/arkade/unmatched-pending-payment-error'

vi.mock('sonner', () => ({
  toast: { error: vi.fn() },
}))

const ARK_TXID = 'ab'.repeat(32)
const UNFINISHED_PAYMENT_ERROR =
  `50,000 sats are in an unfinished payment. This wallet did not complete it, and that amount cannot be spent until the operator clears it. It spends a coin this wallet could not find. Ark transaction: ${ARK_TXID}.`

describe('unfinished unmatched pending payment', () => {
  beforeEach(() => {
    vi.mocked(toast.error).mockClear()
  })

  it('names the locked amount, the missing coin, and the Ark transaction', () => {
    expect(unfinishedUnmatchedPendingPaymentError(50_000, [ARK_TXID])).toBe(
      UNFINISHED_PAYMENT_ERROR,
    )
  })

  it('lists every Ark transaction when more than one payment is unfinished', () => {
    const secondTxid = 'cd'.repeat(32)

    expect(unfinishedUnmatchedPendingPaymentError(50_000, [ARK_TXID, secondTxid])).toBe(
      `50,000 sats are in an unfinished payment. This wallet did not complete it, and that amount cannot be spent until the operator clears it. It spends a coin this wallet could not find. Ark transactions: ${ARK_TXID}, ${secondTxid}.`,
    )
  })

  it('shows that error when a pending payment had no matching checkpoint', () => {
    reportUnmatchedPendingPayment(1, 50_000, [ARK_TXID])

    expect(toast.error).toHaveBeenCalledWith(UNFINISHED_PAYMENT_ERROR)
  })

  it('stays quiet when every pending payment could be checked', () => {
    reportUnmatchedPendingPayment(0, 0, [])

    expect(toast.error).not.toHaveBeenCalled()
  })
})
