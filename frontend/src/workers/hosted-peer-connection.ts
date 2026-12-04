import { transfer, wrap } from 'comlink'
import type { HostedPeerKind } from '@/workers/hosted-peer-kind'
import { getEncryptionWorker } from '@/workers/encryption-factory'
import type { RailWorkerConnection } from '@/workers/rail-worker-controller'

export type HostedPeerConnection<TService> = RailWorkerConnection<TService>

/**
 * Page-facing proxy for a rail worker.
 * The page keeps one end of a MessageChannel. The encryption worker hands the other end
 * to the child it spawns, so calls go straight to the child. The secrets port stays
 * between the encryption worker and the child.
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
    terminate: () => {
      channel.port2.close()
      void getEncryptionWorker()
        .terminatePeerWorker(peer)
        .catch((error: unknown) => {
          console.error(`[hosted-peer] failed to terminate ${peer}`, error)
        })
    },
  }
}
