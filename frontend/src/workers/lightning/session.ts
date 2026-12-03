import {
  parseWalletPayloadJson,
  type NwcConnectionSnapshot,
  type WalletSecretsPayload,
} from '@/lib/wallet/wallet-domain-types'
import {
  updateDecryptedWalletPayload,
  type WorkerWalletPayloadDeps,
} from '@/workers/worker-wallet-payload-update'
import type {
  ConnectedLightningWallet,
  LightningBackendService,
  LightningPayment,
  NwcTestConnectionResult,
} from '@/lib/lightning/lightning-backend-service'
import {
  applyNwcSnapshotPatchesToPayload,
  type NwcSnapshotPatch,
} from '@/lib/lightning/lightning-wallet-snapshot-persistence'
import {
  E2E_NWC_MOCK_CONNECTION_STRING,
  isE2eNwcMockBuild,
} from '@/lib/lightning/e2e-nwc-mock-env'
import type { LightningE2eNwcMockHost, E2eNwcMockCall } from '@/workers/lightning/e2e-mock-host'
import {
  createBackendService as createNwcBackendService,
  fetchNwcChainTipBlockHeight as fetchNwcChainTip,
  type NwcBackendConnection,
} from '@/workers/lightning/nwc-client'
import {
  addLightningConnectionToPayload,
  assertValidNwcConnectionString,
  connectedWalletsFromPayload,
  nwcSnapshotsFromPayload,
  removeLightningConnectionFromPayload,
  renameLightningConnectionInPayload,
  type LightningConnectionDraft,
} from '@/workers/lightning/payload'

export type LightningSessionDeps = WorkerWalletPayloadDeps & {
  e2eMockHost: LightningE2eNwcMockHost | null
  createBackendService?: (config: NwcBackendConnection) => LightningBackendService
  fetchChainTipBlockHeight?: (config: NwcBackendConnection) => Promise<number>
}

export type LightningSessionService = {
  loadLightningConnections(walletId: number): Promise<ConnectedLightningWallet[]>
  addLightningConnection(params: {
    walletId: number
    connection: LightningConnectionDraft
  }): Promise<ConnectedLightningWallet[]>
  removeLightningConnection(params: {
    walletId: number
    connectionId: string
  }): Promise<ConnectedLightningWallet[]>
  renameLightningConnection(params: {
    walletId: number
    connectionId: string
    label: string
  }): Promise<ConnectedLightningWallet[]>
  applyNwcSnapshotPatches(params: {
    walletId: number
    patches: NwcSnapshotPatch[]
  }): Promise<void>
  readNwcSnapshots(walletId: number): Promise<Record<string, NwcConnectionSnapshot>>
  readNwcSnapshot(params: {
    walletId: number
    connectionId: string
  }): Promise<NwcConnectionSnapshot | null>
  getBalance(params: { walletId: number; connectionId: string }): Promise<{ balanceSats: number }>
  listPayments(params: {
    walletId: number
    connectionId: string
  }): Promise<LightningPayment[]>
  createInvoice(params: {
    walletId: number
    connectionId: string
    amountSats?: number
    memo?: string
    expiry?: number
  }): Promise<{ bolt11: string; paymentHash: string }>
  payInvoice(params: {
    walletId: number
    connectionId: string
    bolt11: string
    amountMsats?: number
  }): Promise<{ preimage: string }>
  getChainTipBlockHeight(params: {
    walletId: number
    connectionId: string
  }): Promise<number>
  testConnection(connectionString: string): Promise<NwcTestConnectionResult>
}

async function readPayload(
  deps: LightningSessionDeps,
  walletId: number,
): Promise<WalletSecretsPayload> {
  const encryptedPayload = await deps.encryptedHost.readEncryptedPayload(walletId)
  const plaintext = await deps.secretsProxy.decrypt(encryptedPayload)
  return parseWalletPayloadJson(plaintext)
}

async function writePayload(
  deps: LightningSessionDeps,
  walletId: number,
  applyChange: (payload: WalletSecretsPayload) => WalletSecretsPayload,
): Promise<WalletSecretsPayload> {
  return updateDecryptedWalletPayload(deps, walletId, applyChange)
}

function isE2eMockConnection(connectionString: string): boolean {
  return (
    isE2eNwcMockBuild() &&
    connectionString.trim() === E2E_NWC_MOCK_CONNECTION_STRING
  )
}

async function runE2eMock<T>(deps: LightningSessionDeps, call: E2eNwcMockCall): Promise<T> {
  if (deps.e2eMockHost == null) {
    throw new Error('E2E NWC mock host is not registered')
  }
  return deps.e2eMockHost.run(call) as Promise<T>
}

async function openBackend(
  deps: LightningSessionDeps,
  connectionString: string,
): Promise<LightningBackendService> {
  const createBackend = deps.createBackendService ?? createNwcBackendService
  return createBackend({ type: 'nwc', connectionString })
}

async function readConnectionString(
  deps: LightningSessionDeps,
  walletId: number,
  connectionId: string,
): Promise<string> {
  const payload = await readPayload(deps, walletId)
  const connection = payload.lightningNwcConnections.find(
    (storedConnection) => storedConnection.id === connectionId,
  )
  if (connection == null) {
    throw new Error('Lightning connection not found')
  }
  return connection.connectionString
}

export function createLightningSessionService(
  deps: LightningSessionDeps,
): LightningSessionService {
  return {
    async loadLightningConnections(walletId) {
      const payload = await readPayload(deps, walletId)
      return connectedWalletsFromPayload(walletId, payload)
    },

    async addLightningConnection(params) {
      assertValidNwcConnectionString(params.connection.connectionString)
      const written = await writePayload(deps, params.walletId, (payload) =>
        addLightningConnectionToPayload(payload, params.connection),
      )
      return connectedWalletsFromPayload(params.walletId, written)
    },

    async removeLightningConnection(params) {
      const written = await writePayload(deps, params.walletId, (payload) =>
        removeLightningConnectionFromPayload(payload, params.connectionId),
      )
      return connectedWalletsFromPayload(params.walletId, written)
    },

    async renameLightningConnection(params) {
      const written = await writePayload(deps, params.walletId, (payload) =>
        renameLightningConnectionInPayload(payload, params.connectionId, params.label),
      )
      return connectedWalletsFromPayload(params.walletId, written)
    },

    async applyNwcSnapshotPatches(params) {
      if (params.patches.length === 0) return
      await writePayload(deps, params.walletId, (payload) =>
        applyNwcSnapshotPatchesToPayload(payload, params.patches),
      )
    },

    async readNwcSnapshots(walletId) {
      const payload = await readPayload(deps, walletId)
      return nwcSnapshotsFromPayload(payload)
    },

    async readNwcSnapshot(params) {
      const snapshots = await this.readNwcSnapshots(params.walletId)
      return snapshots[params.connectionId] ?? null
    },

    async getBalance(params) {
      const connectionString = await readConnectionString(
        deps,
        params.walletId,
        params.connectionId,
      )
      if (isE2eMockConnection(connectionString)) {
        return runE2eMock(deps, { method: 'getBalance' })
      }
      const service = await openBackend(deps, connectionString)
      return service.getBalance()
    },

    async listPayments(params) {
      const connectionString = await readConnectionString(
        deps,
        params.walletId,
        params.connectionId,
      )
      if (isE2eMockConnection(connectionString)) {
        return runE2eMock(deps, { method: 'listPayments' })
      }
      const service = await openBackend(deps, connectionString)
      return service.listPayments()
    },

    async createInvoice(params) {
      const connectionString = await readConnectionString(
        deps,
        params.walletId,
        params.connectionId,
      )
      const invoiceParams = {
        amountSats: params.amountSats,
        memo: params.memo,
        expiry: params.expiry,
      }
      if (isE2eMockConnection(connectionString)) {
        return runE2eMock(deps, { method: 'createInvoice', ...invoiceParams })
      }
      const service = await openBackend(deps, connectionString)
      return service.createInvoice(invoiceParams)
    },

    async payInvoice(params) {
      const connectionString = await readConnectionString(
        deps,
        params.walletId,
        params.connectionId,
      )
      if (isE2eMockConnection(connectionString)) {
        return runE2eMock(deps, { method: 'payInvoice' })
      }
      const service = await openBackend(deps, connectionString)
      return service.payInvoice(params.bolt11, {
        ...(params.amountMsats != null ? { amountMsats: params.amountMsats } : {}),
      })
    },

    async getChainTipBlockHeight(params) {
      const connectionString = await readConnectionString(
        deps,
        params.walletId,
        params.connectionId,
      )
      if (isE2eMockConnection(connectionString)) {
        return runE2eMock(deps, { method: 'getChainTipBlockHeight' })
      }
      const fetchChainTip = deps.fetchChainTipBlockHeight ?? fetchNwcChainTip
      return fetchChainTip({ type: 'nwc', connectionString })
    },

    async testConnection(connectionString) {
      if (isE2eMockConnection(connectionString)) {
        return runE2eMock(deps, { method: 'testConnection' })
      }
      const service = await openBackend(deps, connectionString)
      return service.testConnection()
    },
  }
}
