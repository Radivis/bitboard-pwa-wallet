import { transfer, wrap, type Remote } from 'comlink'
import type { HostedPeerKind } from '@/workers/hosted-peer-kind'
import { getEncryptionWorker } from '@/workers/encryption-factory'

export interface HostedPeerConnection<TService> {
  proxy: Remote<TService>
  ready: Promise<void>
  retry: () => Promise<void>
  terminate: () => void
}

/**
 * Page-facing proxy for a rail worker.
 * The MessageChannel stays on the page. The encryption worker keeps the other end
 * and opens the secrets port only toward the child it spawns.
 */
export function createHostedPeerConnection<TService>(
  peer: HostedPeerKind,
): HostedPeerConnection<TService> {
  const channel = new MessageChannel()
  const proxy = wrap<TService>(channel.port2)
  const ready = getEncryptionWorker().attachPeerWorker(peer, transfer(channel.port1, [channel.port1]))
  return {
    proxy,
    ready,
    retry: () => getEncryptionWorker().reattachPeerWorker(peer),
    terminate: () => {
      void getEncryptionWorker()
        .terminatePeerWorker(peer)
        .catch((error: unknown) => {
          console.error(`[hosted-peer] failed to terminate ${peer}`, error)
        })
    },
  }
}
