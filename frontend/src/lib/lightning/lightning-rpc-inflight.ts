/**
 * Main-thread count of Lightning NWC calls. Lock waits for this to hit zero
 * before it terminates the lightning worker, so a pay that already left the
 * device is not reported as a local failure.
 */

let inFlightLightningRpcCount = 0
const lightningRpcIdleWaiters: Array<() => void> = []

function resolveLightningRpcIdleWaiters(): void {
  if (inFlightLightningRpcCount !== 0) return
  const waiters = lightningRpcIdleWaiters.splice(0)
  for (const resolve of waiters) {
    resolve()
  }
}

export function trackLightningRpc<T>(work: Promise<T>): Promise<T> {
  inFlightLightningRpcCount += 1
  return work.finally(() => {
    if (inFlightLightningRpcCount > 0) {
      inFlightLightningRpcCount -= 1
    }
    resolveLightningRpcIdleWaiters()
  })
}

export function awaitLightningRpcQuiescence(): Promise<void> {
  if (inFlightLightningRpcCount === 0) {
    return Promise.resolve()
  }
  return new Promise((resolve) => {
    lightningRpcIdleWaiters.push(resolve)
  })
}

export function resetLightningRpcInFlightForTests(): void {
  inFlightLightningRpcCount = 0
  const waiters = lightningRpcIdleWaiters.splice(0)
  for (const resolve of waiters) {
    resolve()
  }
}
