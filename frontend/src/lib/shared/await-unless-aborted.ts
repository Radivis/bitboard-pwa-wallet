/**
 * Replaces `controller` with a fresh one after aborting it.
 * Waiters keep the signal they captured, so a later operation is not born aborted.
 */
export function abortAndReplaceController(
  controller: AbortController,
  reason: unknown,
): AbortController {
  controller.abort(reason)
  return new AbortController()
}

/**
 * A terminated worker does not settle its Comlink call. Racing `work` against
 * `signal` lets the caller leave a lock when teardown aborts the signal.
 * The losing promise is caught here so it cannot become an unhandled rejection.
 */
export async function awaitUnlessAborted<T>(
  work: Promise<T>,
  signal: AbortSignal,
  reasonFromSignal: (signal: AbortSignal) => Error,
): Promise<T> {
  if (signal.aborted) {
    return Promise.reject(reasonFromSignal(signal))
  }
  let onAbort: () => void = () => undefined
  const aborted = new Promise<never>((_resolve, reject) => {
    onAbort = () => reject(reasonFromSignal(signal))
    signal.addEventListener('abort', onAbort, { once: true })
  })
  void work.catch(() => undefined)
  void aborted.catch(() => undefined)
  try {
    return await Promise.race([work, aborted])
  } finally {
    signal.removeEventListener('abort', onAbort)
  }
}
