/**
 * Identifies the Esplora scan a wallet replacement must not persist.
 * The worker stays up. A scan that already applied keeps its WASM update until
 * the replacement load; its main-thread save must not export after that load.
 */

let onchainSyncAttemptId = 0
let abandonedOnchainSyncAttemptId = 0

export function nextOnchainSyncAttemptId(): number {
  onchainSyncAttemptId += 1
  return onchainSyncAttemptId
}

export function currentOnchainSyncAttemptId(): number {
  return onchainSyncAttemptId
}

export function onchainSyncAttemptWasAbandoned(attemptId: number): boolean {
  return attemptId !== 0 && attemptId === abandonedOnchainSyncAttemptId
}

/** Mark the current scan so its save will not export a replacement wallet. */
export function detachInFlightOnchainSyncForWalletReplacement(): void {
  abandonedOnchainSyncAttemptId = onchainSyncAttemptId
}

export function resetOnchainSyncAttemptStateForTests(): void {
  onchainSyncAttemptId = 0
  abandonedOnchainSyncAttemptId = 0
}
