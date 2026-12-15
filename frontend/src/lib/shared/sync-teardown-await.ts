import {
  abortAndReplaceController,
  awaitUnlessAborted,
} from '@/lib/shared/await-unless-aborted'

export type SyncTeardownAwait<TError extends Error> = {
  signal: () => AbortSignal
  abortAwaits: () => void
  reasonFromSignal: (teardownSignal: AbortSignal) => TError
  awaitUnlessTornDown: <T>(work: Promise<T>, teardownSignal: AbortSignal) => Promise<T>
}

/**
 * One abort controller for a rail sync. Teardown aborts the signal waiters already
 * captured. The next sync reads a fresh signal from `signal()`.
 */
export function createSyncTeardownAwait<TError extends Error>(
  createReason: () => TError,
  isReason: (error: unknown) => error is TError,
): SyncTeardownAwait<TError> {
  let teardownController = new AbortController()

  function reasonFromSignal(teardownSignal: AbortSignal): TError {
    if (isReason(teardownSignal.reason)) {
      return teardownSignal.reason
    }
    return createReason()
  }

  return {
    signal: () => teardownController.signal,
    abortAwaits: () => {
      teardownController = abortAndReplaceController(teardownController, createReason())
    },
    reasonFromSignal,
    awaitUnlessTornDown: (work, teardownSignal) =>
      awaitUnlessAborted(work, teardownSignal, reasonFromSignal),
  }
}
