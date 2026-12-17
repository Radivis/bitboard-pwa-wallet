/**
 * A "did not settle" timeout can fire while submit is still in flight.
 * Mining then races the step inputs. Mine for a confirmation wait, or for a
 * relayed step that is not in ensuringBroadcast.
 */
export function settleTimeoutNeedsConfirmationMine(
  progressPhase: string | null,
  stepRelayed: boolean,
): boolean {
  if (progressPhase === 'waiting') {
    return true
  }
  if (!stepRelayed) {
    return false
  }
  return progressPhase !== 'ensuringBroadcast'
}
