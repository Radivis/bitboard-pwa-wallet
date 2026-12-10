let activeNetworkSwitchController: AbortController | null = null
let networkSwitchChain: Promise<unknown> = Promise.resolve()

/** Abort any network switch still in progress and return the signal for the new one. */
export function startNetworkSwitch(): AbortSignal {
  activeNetworkSwitchController?.abort()
  const controller = new AbortController()
  activeNetworkSwitchController = controller
  return controller.signal
}

/**
 * Run one network switch at a time. The writer lock is reentrant for every
 * caller while it is held, so a newer switch would otherwise load its wallet
 * before the switch it replaced has persisted that wallet.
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

export function resetNetworkSwitchQueueForTests(): void {
  networkSwitchChain = Promise.resolve()
}

export function networkSwitchWasAborted(signal?: AbortSignal): boolean {
  return signal?.aborted === true
}
