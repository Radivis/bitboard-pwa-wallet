import { expose } from 'comlink'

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

export function pageServiceWithoutSecretsPort<T extends object>(
  service: T,
): Omit<T, 'setSecretsPort'> {
  const pageService = { ...service }
  delete (pageService as { setSecretsPort?: unknown }).setSecretsPort
  return pageService
}

/**
 * The page port receives `pageService` only.
 * The secrets client port stays inside this worker.
 * Vitest imports the module on the page, so that path exposes the same service for unit tests.
 */
export function bindPeerPageEndpoint(options: {
  pageService: object
  installSecretsPort: (port: MessagePort) => void
}): void {
  if (!isDedicatedWorkerScope()) {
    expose(options.pageService)
    return
  }
  globalThis.addEventListener('message', (event: MessageEvent) => {
    if (event.data?.kind !== PEER_INIT_KIND) return
    const { secretsPort, apiPort } = event.data as PeerInitMessage
    options.installSecretsPort(secretsPort)
    expose(options.pageService, apiPort)
    globalThis.postMessage({ kind: PEER_READY_KIND })
  })
}
