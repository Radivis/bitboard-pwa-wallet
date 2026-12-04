import type { HostedPeerChild } from '@/workers/connect-hosted-peer'
import type { HostedPeerKind } from '@/workers/hosted-peer-kind'

/** Spawned by the encryption worker so the page never holds the secrets port. */
export function spawnHostedPeer(peer: HostedPeerKind): HostedPeerChild {
  switch (peer) {
    case 'crypto':
      return new Worker(new URL('./crypto.worker.ts', import.meta.url), { type: 'module' })
    case 'arkade':
      return new Worker(new URL('./arkade.worker.ts', import.meta.url), { type: 'module' })
    case 'bark':
      return new Worker(new URL('./bark.worker.ts', import.meta.url), { type: 'module' })
    case 'lightning':
      return new Worker(new URL('./lightning/worker.ts', import.meta.url), { type: 'module' })
    default: {
      const unexpected: never = peer
      throw new Error(`Unknown peer worker ${unexpected}`)
    }
  }
}
