/**
 * Identifies the Esplora scans a wallet replacement must not persist.
 * The worker stays up. A scan that already applied keeps its WASM update until
 * the replacement load; its main-thread save must not export after that load.
 * Every attempt up to the threshold is abandoned, so a later detach cannot
 * revive a scan an earlier detach left running.
 */

let onchainSyncAttemptId = 0
let abandonedThroughOnchainSyncAttemptId = 0

export function nextOnchainSyncAttemptId(): number {
  onchainSyncAttemptId += 1
  return onchainSyncAttemptId
}

export function currentOnchainSyncAttemptId(): number {
  return onchainSyncAttemptId
}

export function onchainSyncAttemptWasAbandoned(attemptId: number): boolean {
  return attemptId !== 0 && attemptId <= abandonedThroughOnchainSyncAttemptId
}

/** Mark every scan started so far so its save will not export a replacement wallet. */
export function markStartedOnchainSyncAttemptsAbandoned(): void {
  abandonedThroughOnchainSyncAttemptId = onchainSyncAttemptId
}

export function resetOnchainSyncAttemptStateForTests(): void {
  onchainSyncAttemptId = 0
  abandonedThroughOnchainSyncAttemptId = 0
}
