/**
 * Main-thread bookkeeping for calls into the lightning worker.
 *
 * Lock waits only for `payInvoice`: a pay that already left the device must not be
 * reported as a local failure. Every other call is cut off when the worker is
 * terminated. A terminated Comlink call never settles on its own, so those calls are
 * rejected here instead of hanging.
 */

let inFlightLightningPaymentCount = 0
const lightningPaymentIdleWaiters: Array<() => void> = []
const pendingLightningWorkerCallRejecters = new Set<(error: Error) => void>()

export class LightningWorkerTerminatedError extends Error {
  constructor() {
    super('Lightning worker was terminated before the call finished')
    this.name = 'LightningWorkerTerminatedError'
  }
}

function resolveLightningPaymentIdleWaiters(): void {
  if (inFlightLightningPaymentCount !== 0) return
  const waiters = lightningPaymentIdleWaiters.splice(0)
  for (const resolve of waiters) {
    resolve()
  }
}

export function trackLightningPayment<T>(work: Promise<T>): Promise<T> {
  inFlightLightningPaymentCount += 1
  return work.finally(() => {
    if (inFlightLightningPaymentCount > 0) {
      inFlightLightningPaymentCount -= 1
    }
    resolveLightningPaymentIdleWaiters()
  })
}

export function awaitLightningPaymentQuiescence(): Promise<void> {
  if (inFlightLightningPaymentCount === 0) {
    return Promise.resolve()
  }
  return new Promise((resolve) => {
    lightningPaymentIdleWaiters.push(resolve)
  })
}

/** Settles like `work`, or rejects with `LightningWorkerTerminatedError` if the worker goes first. */
export function rejectOnLightningWorkerTermination<T>(work: Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    pendingLightningWorkerCallRejecters.add(reject)
    work.then(resolve, reject).finally(() => {
      pendingLightningWorkerCallRejecters.delete(reject)
    })
  })
}

export function rejectPendingLightningWorkerCalls(): void {
  const rejecters = [...pendingLightningWorkerCallRejecters]
  pendingLightningWorkerCallRejecters.clear()
  for (const reject of rejecters) {
    reject(new LightningWorkerTerminatedError())
  }
}

export function resetLightningRpcInFlightForTests(): void {
  inFlightLightningPaymentCount = 0
  pendingLightningWorkerCallRejecters.clear()
  const waiters = lightningPaymentIdleWaiters.splice(0)
  for (const resolve of waiters) {
    resolve()
  }
}
