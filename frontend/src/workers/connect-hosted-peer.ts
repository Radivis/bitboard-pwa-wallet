import { PEER_INIT_KIND, PEER_READY_KIND, type PeerInitMessage } from '@/workers/peer-page-endpoint'
import { hostedPeerLabel, type HostedPeerKind } from '@/workers/hosted-peer-kind'
import { pipeMessagePorts } from '@/workers/pipe-message-port'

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
  reattach(): Promise<void>
  terminate(): void
}

export function openHostedPeer(params: {
  peer: HostedPeerKind
  pagePort: MessagePort
  spawn: () => HostedPeerChild
  exposeSecrets: (port: MessagePort) => void
  readyTimeoutMs?: number
}): HostedPeerSession {
  const readyTimeoutMs = params.readyTimeoutMs ?? DEFAULT_PEER_READY_TIMEOUT_MS
  let epoch = 0
  let child: HostedPeerChild | null = null
  let secretsServerPort: MessagePort | null = null
  let stopPipe: (() => void) | null = null
  let cancelPendingReady: (() => void) | null = null
  let closed = false

  function shutdownChild(): void {
    stopPipe?.()
    stopPipe = null
    secretsServerPort?.close()
    secretsServerPort = null
    child?.terminate()
    child = null
  }

  function fail(detail: string): Error {
    return new Error(`${hostedPeerLabel(params.peer)} worker failed to start: ${detail}`)
  }

  function waitUntilReady(spawned: HostedPeerChild, spawnEpoch: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        cleanup()
        reject(fail('timed out waiting for the worker'))
      }, readyTimeoutMs)

      const onMessage = (event: MessageEvent) => {
        if (event.data?.kind !== PEER_READY_KIND) return
        cleanup()
        if (closed || spawnEpoch !== epoch) {
          reject(fail('attach was cancelled'))
          return
        }
        resolve()
      }

      const onError = (event: ErrorEvent) => {
        cleanup()
        reject(fail(event.message || 'the worker failed to load'))
      }

      const cleanup = () => {
        clearTimeout(timer)
        spawned.removeEventListener('message', onMessage)
        spawned.removeEventListener('error', onError)
        if (cancelPendingReady === cancel) cancelPendingReady = null
      }

      /** A terminated child never answers, so a superseded wait would otherwise run to the timeout. */
      const cancel = () => {
        cleanup()
        reject(fail('attach was cancelled'))
      }

      cancelPendingReady = cancel
      spawned.addEventListener('message', onMessage)
      spawned.addEventListener('error', onError)
    })
  }

  async function spawnAndPipe(): Promise<void> {
    if (closed) {
      throw fail('the page port is closed')
    }
    const spawnEpoch = ++epoch
    cancelPendingReady?.()
    shutdownChild()
    const spawned = params.spawn()
    child = spawned
    const secretsChannel = new MessageChannel()
    const apiChannel = new MessageChannel()
    secretsServerPort = secretsChannel.port1
    params.exposeSecrets(secretsChannel.port1)
    const initMessage: PeerInitMessage = {
      kind: PEER_INIT_KIND,
      secretsPort: secretsChannel.port2,
      apiPort: apiChannel.port2,
    }
    spawned.postMessage(initMessage, [secretsChannel.port2, apiChannel.port2])
    try {
      await waitUntilReady(spawned, spawnEpoch)
    } catch (error) {
      if (child === spawned) {
        spawned.terminate()
        child = null
      }
      if (secretsServerPort === secretsChannel.port1) {
        secretsServerPort = null
      }
      secretsChannel.port1.close()
      apiChannel.port1.close()
      throw error
    }
    if (closed || spawnEpoch !== epoch) {
      spawned.terminate()
      secretsChannel.port1.close()
      apiChannel.port1.close()
      throw fail('attach was cancelled')
    }
    stopPipe = pipeMessagePorts(params.pagePort, apiChannel.port1)
  }

  const ready = spawnAndPipe()

  return {
    ready,
    reattach: () => spawnAndPipe(),
    terminate: () => {
      closed = true
      epoch += 1
      cancelPendingReady?.()
      shutdownChild()
      params.pagePort.close()
    },
  }
}
