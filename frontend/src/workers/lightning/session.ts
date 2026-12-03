import {
  parseWalletPayloadJson,
  type NwcConnectionSnapshot,
  type WalletSecretsPayload,
} from '@/lib/wallet/wallet-domain-types'
import {
  updateDecryptedWalletPayload,
  type WorkerWalletPayloadDeps,
} from '@/workers/worker-wallet-payload-update'
import type { LightningBackendService } from '@/lib/lightning/lightning-backend-service'
import { applyNwcSnapshotPatchesToPayload } from '@/lib/lightning/lightning-wallet-snapshot-persistence'
import {
  E2E_NWC_MOCK_CONNECTION_STRING,
  isE2eNwcMockBuild,
} from '@/lib/lightning/e2e-nwc-mock-env'
import type { LightningE2eNwcMockHost, E2eNwcMockCall } from '@/workers/lightning/e2e-mock-host'
import type { LightningSessionService } from '@/workers/lightning/api'
import {
  createBackendService as createNwcBackendService,
  type NwcBackendConnection,
} from '@/workers/lightning/nwc-client'
import {
  createLightningConnectionRuntime,
  type LightningConnectionRuntime,
} from '@/workers/lightning/connection-runtime'
import {
  addLightningConnectionToPayload,
  assertValidNwcConnectionString,
  connectedWalletsFromPayload,
  nwcSnapshotsFromPayload,
  removeLightningConnectionFromPayload,
  renameLightningConnectionInPayload,
} from '@/workers/lightning/payload'

const LIGHTNING_CONNECTION_NOT_FOUND_MESSAGE = 'Lightning connection not found'

export type LightningSessionDeps = WorkerWalletPayloadDeps & {
  e2eMockHost: LightningE2eNwcMockHost | null
  createBackendService?: (config: NwcBackendConnection) => LightningBackendService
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

/**
 * Cached URI when possible. An id this session has not seen re-reads the payload once,
 * for example a connection another tab added. A known-missing id throws without a decrypt.
 */
async function readConnectionString(
  deps: LightningSessionDeps,
  walletId: number,
  connectionId: string,
  connectionRuntime: LightningConnectionRuntime,
): Promise<string> {
  const cached = connectionRuntime.lookupConnectionString(walletId, connectionId)
  if (cached.kind === 'found') return cached.connectionString
  if (cached.kind === 'missing') {
    throw new Error(LIGHTNING_CONNECTION_NOT_FOUND_MESSAGE)
  }
  await readPayload(deps, walletId, connectionRuntime)
  const refreshed = connectionRuntime.lookupConnectionString(walletId, connectionId)
  if (refreshed.kind === 'found') return refreshed.connectionString
  connectionRuntime.markConnectionMissing(walletId, connectionId)
  throw new Error(LIGHTNING_CONNECTION_NOT_FOUND_MESSAGE)
}

/**
 * `deps` is read on every call. The worker passes live getters, so a new secrets
 * port keeps this session's connection cache and NWC clients.
 */
export function createLightningSessionService(
  deps: LightningSessionDeps,
): LightningSessionService {
  const connectionRuntime = createLightningConnectionRuntime()

  async function callStoredBackend<T>(
    walletId: number,
    connectionId: string,
    mockCall: E2eNwcMockCall,
    callBackend: (backend: LightningBackendService) => Promise<T>,
  ): Promise<T> {
    const connectionString = await readConnectionString(
      deps,
      walletId,
      connectionId,
      connectionRuntime,
    )
    if (isE2eMockConnection(connectionString)) {
      return runE2eMock<T>(deps, mockCall)
    }
    return connectionRuntime.withBackend({
      walletId,
      connectionId,
      connectionString,
      open: (storedConnectionString) => openBackend(deps, storedConnectionString),
      run: callBackend,
    })
  }

  async function writeConnectionList(
    walletId: number,
    applyChange: (payload: WalletSecretsPayload) => WalletSecretsPayload,
  ) {
    const written = await writePayload(deps, walletId, connectionRuntime, applyChange)
    return connectedWalletsFromPayload(walletId, written)
  }

  async function readNwcSnapshots(
    walletId: number,
  ): Promise<Record<string, NwcConnectionSnapshot>> {
    const payload = await readPayload(deps, walletId, connectionRuntime)
    return nwcSnapshotsFromPayload(payload)
  }

  return {
    async loadLightningConnections(walletId) {
      const payload = await readPayload(deps, walletId, connectionRuntime)
      return connectedWalletsFromPayload(walletId, payload)
    },

    async addLightningConnection(params) {
      assertValidNwcConnectionString(params.connection.connectionString)
      return writeConnectionList(params.walletId, (payload) =>
        addLightningConnectionToPayload(payload, params.connection),
      )
    },

    async removeLightningConnection(params) {
      return writeConnectionList(params.walletId, (payload) =>
        removeLightningConnectionFromPayload(payload, params.connectionId),
      )
    },

    async renameLightningConnection(params) {
      return writeConnectionList(params.walletId, (payload) =>
        renameLightningConnectionInPayload(payload, params.connectionId, params.label),
      )
    },

    async applyNwcSnapshotPatches(params) {
      if (params.patches.length === 0) return
      await writePayload(deps, params.walletId, connectionRuntime, (payload) =>
        applyNwcSnapshotPatchesToPayload(payload, params.patches),
      )
    },

    readNwcSnapshots,

    async readNwcSnapshot(params) {
      const snapshots = await readNwcSnapshots(params.walletId)
      return snapshots[params.connectionId] ?? null
    },

    getBalance(params) {
      return callStoredBackend(
        params.walletId,
        params.connectionId,
        { method: 'getBalance' },
        (backend) => backend.getBalance(),
      )
    },

    listPayments(params) {
      return callStoredBackend(
        params.walletId,
        params.connectionId,
        { method: 'listPayments' },
        (backend) => backend.listPayments(),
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
        (backend) => backend.createInvoice(invoiceParams),
      )
    },

    payInvoice(params) {
      return callStoredBackend(
        params.walletId,
        params.connectionId,
        { method: 'payInvoice' },
        (backend) =>
          backend.payInvoice(params.bolt11, {
            ...(params.amountMsats != null ? { amountMsats: params.amountMsats } : {}),
          }),
      )
    },

    getChainTipBlockHeight(params) {
      return callStoredBackend(
        params.walletId,
        params.connectionId,
        { method: 'getChainTipBlockHeight' },
        (backend) => backend.getChainTipBlockHeight(),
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

    async forgetLightningWallet(walletId) {
      connectionRuntime.forgetWallet(walletId)
    },
  }
}
