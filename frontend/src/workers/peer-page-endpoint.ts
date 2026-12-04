import { expose } from 'comlink'
import { reportUncaughtErrorsOn } from '@/workers/peer-crash-report'

export const PEER_INIT_KIND = 'peer-init'
export const PEER_READY_KIND = 'peer-ready'

export type PeerInitMessage = {
  kind: typeof PEER_INIT_KIND
  secretsPort: MessagePort
  apiPort: MessagePort
}

/** Module workers have no `window`. Vitest's jsdom page does. */
export function isDedicatedWorkerScope(): boolean {
  return typeof window === 'undefined'
}

/**
 * No service has a `setSecretsPort` method today, so this removes nothing.
 * It is a second safeguard: if one were added back, the page could install its own port
 * as the secrets server and receive plaintext from `encrypt` requests.
 */
export function pageServiceWithoutSecretsPort<T extends object>(
  service: T,
): Omit<T, 'setSecretsPort'> {
  const pageService = { ...service }
  delete (pageService as { setSecretsPort?: unknown }).setSecretsPort
  return pageService
}

const PAGE_EXPOSURE_MODE = 'test'

/**
 * The page port receives `pageService` only.
 * The secrets client port stays inside this worker.
 * Vitest imports the module on the page, so that path exposes the same service for unit tests.
 * Any other page import throws, because exposing on `window` would answer any origin.
 */
export function bindPeerPageEndpoint(options: {
  pageService: object
  installSecretsPort: (port: MessagePort) => void
}): void {
  if (!isDedicatedWorkerScope()) {
    if (import.meta.env.MODE !== PAGE_EXPOSURE_MODE) {
      throw new Error('Rail worker modules run only inside a worker, not on the page')
    }
    expose(options.pageService)
    return
  }
  globalThis.addEventListener('message', (event: MessageEvent) => {
    if (event.data?.kind !== PEER_INIT_KIND) return
    const { secretsPort, apiPort } = event.data as PeerInitMessage
    options.installSecretsPort(secretsPort)
    expose(options.pageService, apiPort)
    reportUncaughtErrorsOn(globalThis, apiPort)
    globalThis.postMessage({ kind: PEER_READY_KIND })
  })
}
