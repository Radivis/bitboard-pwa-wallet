import type { ConnectedLightningWallet } from '@/lib/lightning/lightning-backend-service'
import { isValidNwcConnectionString } from '@/lib/lightning/lightning-backend-service'
import type { LightningNetworkMode } from '@/lib/lightning/lightning-utils'
import { snapshotMapFromPayload } from '@/lib/lightning/lightning-wallet-snapshot-persistence'
import type {
  NwcConnectionSnapshot,
  StoredNwcLightningConnection,
  WalletSecretsPayload,
} from '@/lib/wallet/wallet-domain-types'

/** Fields the page sends when it adds a connection. The stored URI is not returned. */
export type LightningConnectionDraft = {
  id: string
  label: string
  networkMode: LightningNetworkMode
  connectionString: string
  createdAt: string
}

export function connectedWalletsFromPayload(
  walletId: number,
  payload: WalletSecretsPayload,
): ConnectedLightningWallet[] {
  return payload.lightningNwcConnections.map((storedConnection) => ({
    id: storedConnection.id,
    walletId,
    label: storedConnection.label,
    networkMode: storedConnection.networkMode,
    config: { type: 'nwc' },
    createdAt: storedConnection.createdAt,
  }))
}

function withoutConnectionId(
  connections: StoredNwcLightningConnection[],
  connectionId: string,
): StoredNwcLightningConnection[] {
  return connections.filter((storedConnection) => storedConnection.id !== connectionId)
}

export function addLightningConnectionToPayload(
  payload: WalletSecretsPayload,
  connection: LightningConnectionDraft,
): WalletSecretsPayload {
  const previous = payload.lightningNwcConnections.find(
    (storedConnection) => storedConnection.id === connection.id,
  )
  const storedConnection: StoredNwcLightningConnection = {
    id: connection.id,
    label: connection.label,
    networkMode: connection.networkMode,
    connectionString: connection.connectionString,
    createdAt: connection.createdAt,
    ...(previous?.nwcSnapshot != null ? { nwcSnapshot: previous.nwcSnapshot } : {}),
  }
  return {
    ...payload,
    lightningNwcConnections: [
      ...withoutConnectionId(payload.lightningNwcConnections, connection.id),
      storedConnection,
    ],
  }
}

export function removeLightningConnectionFromPayload(
  payload: WalletSecretsPayload,
  connectionId: string,
): WalletSecretsPayload {
  return {
    ...payload,
    lightningNwcConnections: withoutConnectionId(
      payload.lightningNwcConnections,
      connectionId,
    ),
  }
}

export function renameLightningConnectionInPayload(
  payload: WalletSecretsPayload,
  connectionId: string,
  label: string,
): WalletSecretsPayload {
  return {
    ...payload,
    lightningNwcConnections: payload.lightningNwcConnections.map((storedConnection) =>
      storedConnection.id === connectionId
        ? { ...storedConnection, label }
        : storedConnection,
    ),
  }
}

/** Snapshots keyed by connection id. Connection strings are left out. */
export function nwcSnapshotsFromPayload(
  payload: WalletSecretsPayload,
): Record<string, NwcConnectionSnapshot> {
  const snapshots: Record<string, NwcConnectionSnapshot> = {}
  for (const [connectionId, snapshot] of snapshotMapFromPayload(payload)) {
    if (snapshot != null) {
      snapshots[connectionId] = snapshot
    }
  }
  return snapshots
}

export function assertValidNwcConnectionString(connectionString: string): void {
  if (!isValidNwcConnectionString(connectionString)) {
    throw new Error('Invalid NWC connection string')
  }
}
