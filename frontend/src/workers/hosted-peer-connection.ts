import { transfer, wrap } from 'comlink'
import { HOSTED_PEER_ATTACH_CANCEL } from '@/workers/connect-hosted-peer'
import type { HostedPeerKind } from '@/workers/hosted-peer-kind'
import { getEncryptionWorker } from '@/workers/encryption-factory'
import { watchPeerPortForCrashes } from '@/workers/peer-crash-report'
import type {
  RailWorkerConnection,
  RailWorkerConnectionCallbacks,
} from '@/workers/rail-worker-controller'

export type HostedPeerConnection<TService> = RailWorkerConnection<TService>

/**
 * Page-facing proxy for a rail worker.
 * The page keeps one end of a MessageChannel. The encryption worker hands the other end
 * to the child it spawns, so calls go straight to the child. The secrets port stays
 * between the encryption worker and the child.
 * The child reports its uncaught errors on the same port (see `peer-crash-report.ts`).
 */
export function createHostedPeerConnection<TService>(
  peer: HostedPeerKind,
  { onCrash }: RailWorkerConnectionCallbacks,
): HostedPeerConnection<TService> {
  const channel = new MessageChannel()
  const cancelChannel = new MessageChannel()
  watchPeerPortForCrashes(channel.port2, onCrash)
  const proxy = wrap<TService>(channel.port2)
  const ready = getEncryptionWorker().attachPeerWorker(
    peer,
    transfer(channel.port1, [channel.port1]),
    transfer(cancelChannel.port1, [cancelChannel.port1]),
  )
  return {
    proxy,
    ready,
    terminate: () => {
      cancelChannel.port2.postMessage(HOSTED_PEER_ATTACH_CANCEL)
      cancelChannel.port2.close()
      channel.port2.close()
      void getEncryptionWorker()
        .terminatePeerWorker(peer)
        .catch((error: unknown) => {
          console.error(`[hosted-peer] failed to terminate ${peer}`, error)
        })
    },
  }
}
