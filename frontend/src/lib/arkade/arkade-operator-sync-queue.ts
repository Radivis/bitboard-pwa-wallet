/**
 * One operator sync at a time inside the Arkade worker.
 *
 * The main-thread sync tracker is a different module instance in that worker, so
 * awaiting it does not keep a click's sync from overlapping background key
 * discovery or a boarding-status light sync. Those overlaps share one WASM
 * session and leave the rail on `syncing`.
 */
export type ArkadeOperatorSyncQueue = {
  enqueue<T>(run: () => Promise<T>): Promise<T>
}

export function createArkadeOperatorSyncQueue(): ArkadeOperatorSyncQueue {
  let tail: Promise<void> = Promise.resolve()

  return {
    enqueue<T>(run: () => Promise<T>): Promise<T> {
      const result = tail.then(run, run)
      tail = result.then(
        () => undefined,
        () => undefined,
      )
      return result
    },
  }
}
