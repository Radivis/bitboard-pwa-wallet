let activeNetworkSwitchController: AbortController | null = null
let networkSwitchChain: Promise<unknown> = Promise.resolve()
let activeNetworkSwitch: Promise<void> | null = null

/** Abort any network switch still in progress and return the signal for the new one. */
export function startNetworkSwitch(): AbortSignal {
  activeNetworkSwitchController?.abort()
  const controller = new AbortController()
  activeNetworkSwitchController = controller
  return controller.signal
}

/**
 * Run one network or address-type switch at a time. The writer lock is
 * reentrant for every caller while it is held, so a newer switch would
 * otherwise load its wallet before the switch it replaced has persisted
 * that wallet.
 * Callers already inside a queued switch must not enqueue again.
 */
export function enqueueNetworkSwitch<T>(work: () => Promise<T>): Promise<T> {
  const switchTurn = networkSwitchChain.then(work, work)
  networkSwitchChain = switchTurn.then(
    () => undefined,
    () => undefined,
  )
  return switchTurn
}

/** True while a network switch enqueued by {@link trackNetworkSwitch} has not settled. */
export function isNetworkSwitchInFlight(): boolean {
  return activeNetworkSwitch != null
}

/** Remember the switch the selector started, so choosing the committed network can return to it. */
export function trackNetworkSwitch(switchPromise: Promise<unknown>): void {
  const settled = switchPromise.then(
    () => undefined,
    () => undefined,
  )
  activeNetworkSwitch = settled
  void settled.then(() => {
    if (activeNetworkSwitch === settled) activeNetworkSwitch = null
  })
}

export function resetNetworkSwitchQueueForTests(): void {
  networkSwitchChain = Promise.resolve()
  activeNetworkSwitch = null
  activeNetworkSwitchController = null
}

export function networkSwitchWasAborted(signal?: AbortSignal): boolean {
  return signal?.aborted === true
}
