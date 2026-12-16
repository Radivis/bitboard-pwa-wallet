import { toast } from 'sonner'

function formatUnmatchedPendingSats(sats: number): string {
  if (!Number.isFinite(sats) || sats < 0) {
    return '0'
  }
  return Math.floor(sats).toLocaleString('en-US')
}

function unmatchedArkTransactionSentence(arkTxids: readonly string[]): string {
  const ids = arkTxids.map((txid) => txid.trim()).filter((txid) => txid !== '')
  if (ids.length === 0) {
    return ''
  }
  if (ids.length === 1) {
    return ` Ark transaction: ${ids[0]}.`
  }
  return ` Ark transactions: ${ids.join(', ')}.`
}

/** Shown when a pending Ark payment's checkpoints match nothing this wallet can rebuild. */
export function unfinishedUnmatchedPendingPaymentError(
  sats: number,
  arkTxids: readonly string[] = [],
): string {
  const amount = formatUnmatchedPendingSats(sats)
  const payment =
    `${amount} sats are in an unfinished payment. This wallet did not complete it, and that amount cannot be spent until the operator clears it. It spends a coin this wallet could not find.`
  return `${payment}${unmatchedArkTransactionSentence(arkTxids)}`
}

export function reportUnmatchedPendingPayment(
  unmatchedPendingCount: number,
  unmatchedPendingSats: number,
  unmatchedPendingArkTxids: readonly string[] = [],
): void {
  if (unmatchedPendingCount <= 0) {
    return
  }
  toast.error(unfinishedUnmatchedPendingPaymentError(unmatchedPendingSats, unmatchedPendingArkTxids))
}
