import { createSyncTeardownAwait } from '@/lib/shared/sync-teardown-await'

/** The scan or its save was told to stop waiting. The worker call may still be pending. */
export class OnchainSyncTornDownError extends Error {
  constructor() {
    super('On-chain sync stopped because the attempt was torn down')
    this.name = 'OnchainSyncTornDownError'
  }
}

export function isOnchainSyncTornDownError(error: unknown): error is OnchainSyncTornDownError {
  return error instanceof OnchainSyncTornDownError
}

const onchainSyncTeardown = createSyncTeardownAwait(
  () => new OnchainSyncTornDownError(),
  isOnchainSyncTornDownError,
)

export const onchainSyncTeardownSignal = onchainSyncTeardown.signal
export const onchainSyncTornDownReason = onchainSyncTeardown.reasonFromSignal

/** Stops in-flight scan and save waits. The next sync captures a new signal. */
export const abortOnchainSyncAwaitsForTeardown = onchainSyncTeardown.abortAwaits

export const awaitUnlessOnchainSyncIsTornDown = onchainSyncTeardown.awaitUnlessTornDown
