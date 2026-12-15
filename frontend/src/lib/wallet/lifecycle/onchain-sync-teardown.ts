import {
  abortAndReplaceController,
  awaitUnlessAborted,
} from '@/lib/shared/await-unless-aborted'

/** The scan or its save was told to stop waiting. The worker call may still be pending. */
export class OnchainSyncTornDownError extends Error {
  constructor() {
    super('On-chain sync stopped because the attempt was torn down')
    this.name = 'OnchainSyncTornDownError'
  }
}

let onchainSyncTeardownController = new AbortController()

export function isOnchainSyncTornDownError(error: unknown): error is OnchainSyncTornDownError {
  return error instanceof OnchainSyncTornDownError
}

export function onchainSyncTeardownSignal(): AbortSignal {
  return onchainSyncTeardownController.signal
}

export function onchainSyncTornDownReason(signal: AbortSignal): OnchainSyncTornDownError {
  if (isOnchainSyncTornDownError(signal.reason)) {
    return signal.reason
  }
  return new OnchainSyncTornDownError()
}

/** Stops in-flight scan and save waits. The next sync captures a new signal. */
export function abortOnchainSyncAwaitsForTeardown(): void {
  onchainSyncTeardownController = abortAndReplaceController(
    onchainSyncTeardownController,
    new OnchainSyncTornDownError(),
  )
}

export function awaitUnlessOnchainSyncIsTornDown<T>(
  work: Promise<T>,
  teardownSignal: AbortSignal,
): Promise<T> {
  return awaitUnlessAborted(work, teardownSignal, onchainSyncTornDownReason)
}
