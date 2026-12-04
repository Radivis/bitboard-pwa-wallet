export const HOSTED_PEER_KINDS = ['crypto', 'arkade', 'bark', 'lightning'] as const

export type HostedPeerKind = (typeof HOSTED_PEER_KINDS)[number]

export function isHostedPeerKind(value: string): value is HostedPeerKind {
  return (HOSTED_PEER_KINDS as readonly string[]).includes(value)
}

export function hostedPeerLabel(peer: HostedPeerKind): string {
  switch (peer) {
    case 'crypto':
      return 'Crypto'
    case 'arkade':
      return 'Arkade'
    case 'bark':
      return 'Bark'
    case 'lightning':
      return 'Lightning'
    default: {
      const unexpected: never = peer
      return unexpected
    }
  }
}
