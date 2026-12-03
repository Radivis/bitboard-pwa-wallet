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

type CachedNwcBackend = {
  connectionString: string
  backend: LightningBackendService
}

/**
 * Connection strings and one NWC client per stored connection for this unlock.
 * Lock terminates the worker, which drops both with the worker heap.
 * A missing wallet entry means "not loaded yet". An entry with no id means
 * the payload was loaded and that connection is gone.
 * A client whose URI changed or whose connection was removed is closed, which
 * drops its relay sockets.
 */
type LightningConnectionRuntime = {
  remember(walletId: number, payload: WalletSecretsPayload): void
  connectionString(walletId: number, connectionId: string): string | undefined
  backendFor(
    walletId: number,
    connectionId: string,
    connectionString: string,
    open: (connectionString: string) => LightningBackendService,
  ): LightningBackendService
}

function createLightningConnectionRuntime(): LightningConnectionRuntime {
  const connectionStringsByWallet = new Map<number, Map<string, string>>()
  const backendsByWallet = new Map<number, Map<string, CachedNwcBackend>>()

  function closeCachedBackend(cached: CachedNwcBackend): void {
    cached.backend.close()
  }

  return {
    remember(walletId, payload) {
      const byConnectionId = new Map<string, string>()
      for (const storedConnection of payload.lightningNwcConnections) {
        byConnectionId.set(storedConnection.id, storedConnection.connectionString)
      }
      connectionStringsByWallet.set(walletId, byConnectionId)

      const cachedBackends = backendsByWallet.get(walletId)
      if (cachedBackends == null) return
      for (const [connectionId, cached] of cachedBackends) {
        const nextConnectionString = byConnectionId.get(connectionId)
        if (nextConnectionString == null || nextConnectionString !== cached.connectionString) {
          cachedBackends.delete(connectionId)
          closeCachedBackend(cached)
        }
      }
    },
    connectionString(walletId, connectionId) {
      const knownConnections = connectionStringsByWallet.get(walletId)
      if (knownConnections == null) return undefined
      const connectionString = knownConnections.get(connectionId)
      if (connectionString == null) {
        throw new Error('Lightning connection not found')
      }
      return connectionString
    },
    backendFor(walletId, connectionId, connectionString, open) {
      let cachedBackends = backendsByWallet.get(walletId)
      if (cachedBackends == null) {
        cachedBackends = new Map()
        backendsByWallet.set(walletId, cachedBackends)
      }
      const cached = cachedBackends.get(connectionId)
      if (cached != null && cached.connectionString === connectionString) {
        return cached.backend
      }
      if (cached != null) {
        cachedBackends.delete(connectionId)
        closeCachedBackend(cached)
      }
      const backend = open(connectionString)
      cachedBackends.set(connectionId, { connectionString, backend })
      return backend
    },
  }
}

async function readPayload(
  deps: LightningSessionDeps,
  walletId: number,
  connectionRuntime: LightningConnectionRuntime,
): Promise<WalletSecretsPayload> {
  const encryptedPayload = await deps.encryptedHost.readEncryptedPayload(walletId)
  const plaintext = await deps.secretsProxy.decrypt(encryptedPayload)
  const payload = parseWalletPayloadJson(plaintext)
  connectionRuntime.remember(walletId, payload)
  return payload
}

async function writePayload(
  deps: LightningSessionDeps,
  walletId: number,
  connectionRuntime: LightningConnectionRuntime,
  applyChange: (payload: WalletSecretsPayload) => WalletSecretsPayload,
): Promise<WalletSecretsPayload> {
  const written = await updateDecryptedWalletPayload(deps, walletId, applyChange)
  connectionRuntime.remember(walletId, written)
  return written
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

function openBackend(
  deps: LightningSessionDeps,
  connectionString: string,
): LightningBackendService {
  const createBackend = deps.createBackendService ?? createNwcBackendService
  return createBackend({ type: 'nwc', connectionString })
}

async function readConnectionString(
  deps: LightningSessionDeps,
  walletId: number,
  connectionId: string,
  connectionRuntime: LightningConnectionRuntime,
): Promise<string> {
  const cached = connectionRuntime.connectionString(walletId, connectionId)
  if (cached != null) return cached
  await readPayload(deps, walletId, connectionRuntime)
  const refreshed = connectionRuntime.connectionString(walletId, connectionId)
  if (refreshed == null) {
    throw new Error('Lightning connection not found')
  }
  return refreshed
}

type ReusedLightningSession = {
  secretsProxy: LightningSessionDeps['secretsProxy']
  encryptedHost: LightningSessionDeps['encryptedHost']
  e2eMockHost: LightningSessionDeps['e2eMockHost']
  service: LightningSessionService
}

let reusedLightningSession: ReusedLightningSession | null = null

/**
 * One session per worker lifetime, so the connection-string cache survives
 * from one NWC call to the next. A new secrets port or DB host starts a new session.
 */
export function getLightningSessionService(deps: LightningSessionDeps): LightningSessionService {
  if (
    reusedLightningSession != null &&
    reusedLightningSession.secretsProxy === deps.secretsProxy &&
    reusedLightningSession.encryptedHost === deps.encryptedHost &&
    reusedLightningSession.e2eMockHost === deps.e2eMockHost
  ) {
    return reusedLightningSession.service
  }
  const service = createLightningSessionService(deps)
  reusedLightningSession = {
    secretsProxy: deps.secretsProxy,
    encryptedHost: deps.encryptedHost,
    e2eMockHost: deps.e2eMockHost,
    service,
  }
  return service
}

export function resetLightningSessionServiceForTests(): void {
  reusedLightningSession = null
}

export function createLightningSessionService(
  deps: LightningSessionDeps,
): LightningSessionService {
  const connectionRuntime = createLightningConnectionRuntime()

  async function withStoredConnection<T>(
    walletId: number,
    connectionId: string,
    runWithConnectionString: (connectionString: string) => Promise<T>,
  ): Promise<T> {
    const connectionString = await readConnectionString(
      deps,
      walletId,
      connectionId,
      connectionRuntime,
    )
    return runWithConnectionString(connectionString)
  }

  function callStoredBackend<T>(
    walletId: number,
    connectionId: string,
    mockCall: E2eNwcMockCall,
    callBackend: (service: LightningBackendService) => Promise<T>,
  ): Promise<T> {
    return withStoredConnection(walletId, connectionId, async (connectionString) => {
      if (isE2eMockConnection(connectionString)) {
        return runE2eMock<T>(deps, mockCall)
      }
      const backend = connectionRuntime.backendFor(
        walletId,
        connectionId,
        connectionString,
        (storedConnectionString) => openBackend(deps, storedConnectionString),
      )
      return callBackend(backend)
    })
  }

  return {
    async loadLightningConnections(walletId) {
      const payload = await readPayload(deps, walletId, connectionRuntime)
      return connectedWalletsFromPayload(walletId, payload)
    },

    async addLightningConnection(params) {
      assertValidNwcConnectionString(params.connection.connectionString)
      const written = await writePayload(
        deps,
        params.walletId,
        connectionRuntime,
        (payload) => addLightningConnectionToPayload(payload, params.connection),
      )
      return connectedWalletsFromPayload(params.walletId, written)
    },

    async removeLightningConnection(params) {
      const written = await writePayload(
        deps,
        params.walletId,
        connectionRuntime,
        (payload) => removeLightningConnectionFromPayload(payload, params.connectionId),
      )
      return connectedWalletsFromPayload(params.walletId, written)
    },

    async renameLightningConnection(params) {
      const written = await writePayload(
        deps,
        params.walletId,
        connectionRuntime,
        (payload) =>
          renameLightningConnectionInPayload(payload, params.connectionId, params.label),
      )
      return connectedWalletsFromPayload(params.walletId, written)
    },

    async applyNwcSnapshotPatches(params) {
      if (params.patches.length === 0) return
      await writePayload(deps, params.walletId, connectionRuntime, (payload) =>
        applyNwcSnapshotPatchesToPayload(payload, params.patches),
      )
    },

    async readNwcSnapshots(walletId) {
      const payload = await readPayload(deps, walletId, connectionRuntime)
      return nwcSnapshotsFromPayload(payload)
    },

    async readNwcSnapshot(params) {
      const snapshots = await this.readNwcSnapshots(params.walletId)
      return snapshots[params.connectionId] ?? null
    },

    getBalance(params) {
      return callStoredBackend(
        params.walletId,
        params.connectionId,
        { method: 'getBalance' },
        (service) => service.getBalance(),
      )
    },

    listPayments(params) {
      return callStoredBackend(
        params.walletId,
        params.connectionId,
        { method: 'listPayments' },
        (service) => service.listPayments(),
      )
    },

    createInvoice(params) {
      const invoiceParams = {
        amountSats: params.amountSats,
        memo: params.memo,
        expiry: params.expiry,
      }
      return callStoredBackend(
        params.walletId,
        params.connectionId,
        { method: 'createInvoice', ...invoiceParams },
        (service) => service.createInvoice(invoiceParams),
      )
    },

    payInvoice(params) {
      return callStoredBackend(
        params.walletId,
        params.connectionId,
        { method: 'payInvoice' },
        (service) =>
          service.payInvoice(params.bolt11, {
            ...(params.amountMsats != null ? { amountMsats: params.amountMsats } : {}),
          }),
      )
    },

    getChainTipBlockHeight(params) {
      return withStoredConnection(
        params.walletId,
        params.connectionId,
        async (connectionString) => {
          if (isE2eMockConnection(connectionString)) {
            return runE2eMock<number>(deps, { method: 'getChainTipBlockHeight' })
          }
          if (deps.fetchChainTipBlockHeight != null) {
            return deps.fetchChainTipBlockHeight({ type: 'nwc', connectionString })
          }
          return connectionRuntime
            .backendFor(params.walletId, params.connectionId, connectionString, (storedConnectionString) =>
              openBackend(deps, storedConnectionString),
            )
            .getChainTipBlockHeight()
        },
      )
    },

    async testConnection(connectionString) {
      if (isE2eMockConnection(connectionString)) {
        return runE2eMock(deps, { method: 'testConnection' })
      }
      const backend = openBackend(deps, connectionString)
      try {
        return await backend.testConnection()
      } finally {
        backend.close()
      }
    },
  }
}
