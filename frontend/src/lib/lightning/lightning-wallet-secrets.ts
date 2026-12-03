import type { ConnectedLightningWallet } from '@/lib/lightning/lightning-backend-service'
import { getReadyLightningWorker } from '@/workers/lightning/ready'
import type { LightningConnectionDraft } from '@/workers/lightning/payload'

export type { LightningConnectionDraft }

export type LightningConnectionCommand =
  | { kind: 'add'; connection: LightningConnectionDraft }
  | { kind: 'remove'; connectionId: string }
  | { kind: 'rename'; connectionId: string; label: string }

export async function loadLightningConnectionsForWallet(params: {
  walletId: number
}): Promise<ConnectedLightningWallet[]> {
  const worker = await getReadyLightningWorker()
  return worker.loadLightningConnections(params.walletId)
}

/**
 * Applies one connection-list command inside the wallet-secrets CAS.
 * Returns the public list that was written. Connection strings stay in the worker.
 */
export async function applyLightningConnectionCommand(params: {
  walletId: number
  command: LightningConnectionCommand
}): Promise<ConnectedLightningWallet[]> {
  const worker = await getReadyLightningWorker()
  switch (params.command.kind) {
    case 'add':
      return worker.addLightningConnection({
        walletId: params.walletId,
        connection: params.command.connection,
      })
    case 'remove':
      return worker.removeLightningConnection({
        walletId: params.walletId,
        connectionId: params.command.connectionId,
      })
    case 'rename':
      return worker.renameLightningConnection({
        walletId: params.walletId,
        connectionId: params.command.connectionId,
        label: params.command.label,
      })
  }
}
