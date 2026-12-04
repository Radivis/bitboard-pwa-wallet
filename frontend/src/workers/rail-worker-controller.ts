import type { Remote } from 'comlink'

export type RailWorkerHealthStatus = 'initializing' | 'healthy' | 'error' | 'crashed'

export interface RailWorkerService {
  ping(): Promise<unknown>
}

export interface RailWorkerConnection<TService> {
  proxy: Remote<TService>
  ready: Promise<void>
  terminate: () => void
}

export interface RailWorkerConnectionCallbacks {
  /** An uncaught error in the worker, or a reply the page could not deserialize. */
  onCrash: (message: string) => void
}

interface RailWorkerState<TService> {
  connection: RailWorkerConnection<TService>
  status: RailWorkerHealthStatus
  lastError: string | null
  pollTimer: ReturnType<typeof setInterval> | null
  /** True when the child failed to start. The next whenReady replaces the connection. */
  attachFailed: boolean
  ready: Promise<void>
}

const HEALTH_POLL_INTERVAL_MS = 5_000
const WORKER_STARTUP_POLL_MS = 25
const WORKER_STARTUP_TIMEOUT_MS = 30_000

export interface RailWorkerControllerOptions<TService extends RailWorkerService> {
  /** Log prefix without brackets, for example `arkade-factory`. */
  logPrefix: string
  /** Display name used in thrown errors, for example `Arkade`. */
  workerName: string
  createConnection: (callbacks: RailWorkerConnectionCallbacks) => RailWorkerConnection<TService>
  /** Runs on every terminate, including when no worker is alive. */
  onTerminate?: () => void
}

export interface RailWorkerController<TService> {
  waitUntilHealthy: () => Promise<void>
  whenReady: () => Promise<void>
  getIfExists: () => Remote<TService> | null
  get: () => Remote<TService>
  terminate: () => void
  getHealthStatus: () => { status: RailWorkerHealthStatus; lastError: string | null }
  onHealthChange: (
    listener: (status: RailWorkerHealthStatus, error: string | null) => void,
  ) => () => void
}

export function createRailWorkerController<TService extends RailWorkerService>(
  options: RailWorkerControllerOptions<TService>,
): RailWorkerController<TService> {
  let state: RailWorkerState<TService> | null = null
  const statusListeners = new Set<
    (status: RailWorkerHealthStatus, error: string | null) => void
  >()

  function notifyListeners() {
    if (!state) return
    for (const listener of statusListeners) {
      listener(state.status, state.lastError)
    }
  }

  function setStatus(newStatus: RailWorkerHealthStatus, error: string | null = null) {
    if (!state) return
    state.status = newStatus
    state.lastError = error
    notifyListeners()
  }

  function startHealthPolling() {
    if (!state || state.pollTimer) return

    state.pollTimer = setInterval(async () => {
      if (!state) return
      try {
        await state.connection.proxy.ping()
        if (state.status === 'crashed') {
          setStatus('healthy')
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        console.error(`[${options.logPrefix}] Health poll failed:`, message)
        setStatus('crashed', message)
      }
    }, HEALTH_POLL_INTERVAL_MS)
  }

  function stopHealthPolling() {
    if (!state?.pollTimer) return
    clearInterval(state.pollTimer)
    state.pollTimer = null
  }

  async function verifyWorkerHealth(proxy: Remote<TService>): Promise<void> {
    try {
      await proxy.ping()
      setStatus('healthy')
      console.info(`[${options.logPrefix}] Worker health check passed`)
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      console.error(`[${options.logPrefix}] Worker health check failed:`, message)
      setStatus('error', message)
      throw new Error(`${options.workerName} worker failed to initialize: ${message}`, {
        cause: err,
      })
    }
  }

  /** A terminated or retried attach can settle late. Only the current one may change state. */
  function watchReady(owner: RailWorkerState<TService>) {
    const ready = owner.ready
    // Each attach gets its own state and `owner.ready` is never reassigned, so the second
    // clause cannot fail today. It guards a future retry that reuses the state in place.
    const ownsCurrentAttach = () => state === owner && owner.ready === ready
    ready.then(
      () => {
        if (!ownsCurrentAttach()) return
        owner.attachFailed = false
        verifyWorkerHealth(owner.connection.proxy)
          .then(() => {
            startHealthPolling()
          })
          .catch(() => {
            startHealthPolling()
          })
      },
      (err: unknown) => {
        if (!ownsCurrentAttach()) return
        const message = err instanceof Error ? err.message : String(err)
        console.error(`[${options.logPrefix}] Worker failed to start:`, message)
        owner.attachFailed = true
        setStatus('error', message)
      },
    )
  }

  function reportCrash(owner: RailWorkerState<TService> | null, message: string) {
    if (owner == null || state !== owner) return
    console.error(`[${options.logPrefix}] Worker error:`, message)
    setStatus('crashed', message)
  }

  function start() {
    let owner: RailWorkerState<TService> | null = null
    const connection = options.createConnection({
      onCrash: (message) => reportCrash(owner, message),
    })
    owner = {
      connection,
      status: 'initializing',
      lastError: null,
      pollTimer: null,
      attachFailed: false,
      ready: connection.ready,
    }
    state = owner
    watchReady(owner)
  }

  function getHealthStatus(): { status: RailWorkerHealthStatus; lastError: string | null } {
    if (!state) return { status: 'initializing', lastError: null }
    return { status: state.status, lastError: state.lastError }
  }

  async function waitUntilHealthy(): Promise<void> {
    get()
    const deadline = Date.now() + WORKER_STARTUP_TIMEOUT_MS
    for (;;) {
      const { status, lastError } = getHealthStatus()
      if (status === 'healthy') return
      if (status === 'error' || status === 'crashed') {
        throw new Error(lastError ?? `${options.workerName} worker unavailable`)
      }
      if (Date.now() >= deadline) {
        throw new Error(`${options.workerName} worker did not become ready in time`)
      }
      await new Promise((resolve) => setTimeout(resolve, WORKER_STARTUP_POLL_MS))
    }
  }

  function whenReady(): Promise<void> {
    if (!state) {
      start()
      return state!.ready
    }
    if (state.attachFailed) {
      // The failed child took the page port with it, so the retry needs a new channel and proxy.
      terminate()
      start()
      return state!.ready
    }
    return state.ready
  }

  function get(): Remote<TService> {
    if (!state) start()
    return state!.connection.proxy
  }

  function terminate(): void {
    if (state) {
      stopHealthPolling()
      state.connection.terminate()
      state = null
    }
    options.onTerminate?.()
  }

  function onHealthChange(
    listener: (status: RailWorkerHealthStatus, error: string | null) => void,
  ): () => void {
    statusListeners.add(listener)
    return () => statusListeners.delete(listener)
  }

  return {
    waitUntilHealthy,
    whenReady,
    getIfExists: () => state?.connection.proxy ?? null,
    get,
    terminate,
    getHealthStatus,
    onHealthChange,
  }
}
