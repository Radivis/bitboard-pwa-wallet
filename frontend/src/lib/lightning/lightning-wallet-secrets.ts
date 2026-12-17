import type { ConnectedLightningWallet } from '@/lib/lightning/lightning-backend-service'
import { callReadyLightningWorker } from '@/workers/lightning/ready'
import type { LightningConnectionDraft } from '@/workers/lightning/payload'

export type { LightningConnectionDraft }

export type LightningConnectionCommand =
  | { kind: 'add'; connection: LightningConnectionDraft }
  | { kind: 'remove'; connectionId: string }
  | { kind: 'rename'; connectionId: string; label: string }

export async function loadLightningConnectionsForWallet(params: {
  walletId: number
}): Promise<ConnectedLightningWallet[]> {
  return callReadyLightningWorker((worker) => worker.loadLightningConnections(params.walletId))
}

/**
 * Applies one connection-list command inside the wallet-secrets CAS.
 * Returns the public list that was written. Connection strings stay in the worker.
 */
export async function applyLightningConnectionCommand(params: {
  walletId: number
  command: LightningConnectionCommand
}): Promise<ConnectedLightningWallet[]> {
  const { walletId, command } = params
  return callReadyLightningWorker((worker) => {
    switch (command.kind) {
      case 'add':
        return worker.addLightningConnection({ walletId, connection: command.connection })
      case 'remove':
        return worker.removeLightningConnection({ walletId, connectionId: command.connectionId })
      case 'rename':
        return worker.renameLightningConnection({
          walletId,
          connectionId: command.connectionId,
          label: command.label,
        })
    }
  })
}
