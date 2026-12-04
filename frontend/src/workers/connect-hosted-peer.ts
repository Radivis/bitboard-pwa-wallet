import { PEER_INIT_KIND, PEER_READY_KIND, type PeerInitMessage } from '@/workers/peer-page-endpoint'
import { hostedPeerLabel, type HostedPeerKind } from '@/workers/hosted-peer-kind'

const DEFAULT_PEER_READY_TIMEOUT_MS = 30_000

export interface HostedPeerChild {
  postMessage(message: PeerInitMessage, transfer: Transferable[]): void
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void
  addEventListener(type: 'error', listener: (event: ErrorEvent) => void): void
  removeEventListener(type: 'message', listener: (event: MessageEvent) => void): void
  removeEventListener(type: 'error', listener: (event: ErrorEvent) => void): void
  terminate(): void
}

export interface HostedPeerSession {
  ready: Promise<void>
  terminate(): void
}

/**
 * Spawns one child. The child gets the secrets client port and the page's port, which
 * becomes its public API endpoint. Page calls go straight to the child. This worker keeps
 * only the secrets server end.
 */
export function openHostedPeer(params: {
  peer: HostedPeerKind
  pagePort: MessagePort
  spawn: () => HostedPeerChild
  exposeSecrets: (port: MessagePort) => void
  readyTimeoutMs?: number
}): HostedPeerSession {
  const readyTimeoutMs = params.readyTimeoutMs ?? DEFAULT_PEER_READY_TIMEOUT_MS
  const child = params.spawn()
  const secretsChannel = new MessageChannel()
  let cancelPendingReady: (() => void) | null = null

  function shutdown(): void {
    secretsChannel.port1.close()
    child.terminate()
  }

  function fail(detail: string): Error {
    return new Error(`${hostedPeerLabel(params.peer)} worker failed to start: ${detail}`)
  }

  function waitUntilReady(): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        cleanup()
        reject(fail('timed out waiting for the worker'))
      }, readyTimeoutMs)

      const onMessage = (event: MessageEvent) => {
        if (event.data?.kind !== PEER_READY_KIND) return
        cleanup()
        resolve()
      }

      const onError = (event: ErrorEvent) => {
        cleanup()
        reject(fail(event.message || 'the worker failed to load'))
      }

      const cleanup = () => {
        clearTimeout(timer)
        child.removeEventListener('message', onMessage)
        child.removeEventListener('error', onError)
        cancelPendingReady = null
      }

      /** A terminated child never answers, so the wait would otherwise run to the timeout. */
      cancelPendingReady = () => {
        cleanup()
        reject(fail('attach was cancelled'))
      }

      child.addEventListener('message', onMessage)
      child.addEventListener('error', onError)
    })
  }

  params.exposeSecrets(secretsChannel.port1)
  const initMessage: PeerInitMessage = {
    kind: PEER_INIT_KIND,
    secretsPort: secretsChannel.port2,
    apiPort: params.pagePort,
  }
  child.postMessage(initMessage, [secretsChannel.port2, params.pagePort])

  const ready = waitUntilReady().catch((error: unknown) => {
    shutdown()
    throw error
  })

  return {
    ready,
    terminate: () => {
      cancelPendingReady?.()
      shutdown()
    },
  }
}
