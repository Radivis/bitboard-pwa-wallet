import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Kysely } from 'kysely'
import type { Database } from '@/db/schema'
import { createTestDatabase } from '@/db/test-helpers'
import { saveWalletSecrets } from '@/db/wallet-persistence'
import {
  loadWalletSecretsPayload,
  updateWalletSecretsPayloadWithRetry,
} from '@/db/__tests__/wallet-secrets-plaintext'
import { beginWalletSecretsSession, endWalletSecretsSession } from '@/lib/wallet/wallet-secrets-session'
import {
  applyLightningConnectionCommand,
  loadLightningConnectionsForWallet,
} from '@/lib/lightning/lightning-wallet-secrets'
import type { WalletSecrets } from '@/db/wallet-persistence'
import { TEST_MNEMONIC_12 } from '@/test-utils/test-providers'
import type { StoredNwcLightningConnection } from '@/lib/wallet/wallet-domain-types'

vi.mock('@/workers/encryption-factory', async () => {
  const { getMockEncryptionWorker } = await import('@/db/__tests__/mock-encryption-worker')
  return {
    getEncryptionWorker: () => getMockEncryptionWorker(),
  }
})

vi.mock('@/workers/lightning/ready', async () => {
  const { getLightningWorker } = await import('@/workers/lightning/factory')
  return {
    callReadyLightningWorker: <T>(
      call: (worker: ReturnType<typeof getLightningWorker>) => Promise<T>,
    ) => call(getLightningWorker()),
  }
})

vi.mock('@/workers/lightning/factory', async () => {
  const { createLightningSessionService } = await import('@/workers/lightning/session')
  const { createEncryptedWalletSecretsHost } = await import(
    '@/lib/wallet/encrypted-wallet-secrets-host'
  )
  const { getMockEncryptionWorker } = await import('@/db/__tests__/mock-encryption-worker')
  return {
    getLightningWorker: () => {
      const encryptionWorker = getMockEncryptionWorker()
      return createLightningSessionService({
        secretsProxy: {
          beginSession: async () => undefined,
          endSession: async () => undefined,
          isSessionActive: async () => true,
          decrypt: (encryptedBlob) => encryptionWorker.decryptData(encryptedBlob),
          encrypt: (plaintext) => encryptionWorker.encryptData(plaintext),
        },
        encryptedHost: createEncryptedWalletSecretsHost(),
        e2eMockHost: null,
        createBackendService: () => {
          throw new Error('NWC client is not used by connection persistence tests')
        },
      })
    },
  }
})

let testDb: Kysely<Database>

vi.mock('@/db/database', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/db/database')>()
  return {
    ...actual,
    getDatabase: () => testDb,
  }
})

const CONNECTION_SECRET =
  'nostr+walletconnect://0000000000000000000000000000000000000000000000000000000000000000?relay=wss%3A%2F%2Frelay.example.com'
const SECOND_CONNECTION_SECRET =
  'nostr+walletconnect://1111111111111111111111111111111111111111111111111111111111111111?relay=wss%3A%2F%2Frelay.example.com'

describe('lightning-wallet-secrets persistence', () => {
  const password = 'test-password'
  let walletId: number

  const baseSecrets: WalletSecrets = {
    mnemonic: TEST_MNEMONIC_12,
    descriptorWallets: [
      {
        network: 'signet',
        addressType: 'taproot',
        accountId: 0,
        externalDescriptor: 'tr(xpub.../0/*)',
        internalDescriptor: 'tr(xpub.../1/*)',
        changeSet: '{}',
        fullScanDone: false,
      },
    ],
    lightningNwcConnections: [
      {
        id: 'conn-1',
        label: 'Conn 1',
        networkMode: 'signet',
        connectionString: CONNECTION_SECRET,
        createdAt: '2020-01-01T00:00:00.000Z',
        nwcSnapshot: {
          balanceSats: 100,
          balanceUpdatedAt: '2020-01-02T00:00:00.000Z',
          payments: [],
          paymentsUpdatedAt: '2020-01-02T00:00:00.000Z',
        },
      },
    ],
    arkadeAccounts: [],
    activeArkadeAccountIdByNetwork: {},
    barkAccounts: [],
  }

  beforeEach(async () => {
    testDb = await createTestDatabase()
    await beginWalletSecretsSession(password)
    const result = await testDb
      .insertInto('wallets')
      .values({ name: 'Test Wallet', created_at: new Date().toISOString() })
      .executeTakeFirstOrThrow()
    walletId = Number(result.insertId)
    await saveWalletSecrets({
      walletDb: testDb,
      walletId,
      secrets: baseSecrets,
    })
  })

  afterEach(async () => {
    await endWalletSecretsSession()
    await testDb.destroy()
  })

  function secondStoredConnection(): StoredNwcLightningConnection {
    return {
      id: 'conn-2',
      label: 'Conn 2',
      networkMode: 'signet',
      connectionString: SECOND_CONNECTION_SECRET,
      createdAt: '2020-01-03T00:00:00.000Z',
    }
  }

  it('preserves existing snapshots when updating the connection list', async () => {
    const written = await applyLightningConnectionCommand({
      walletId,
      command: {
        kind: 'add',
        connection: {
          id: 'conn-2',
          label: 'Conn 2',
          networkMode: 'signet',
          connectionString: SECOND_CONNECTION_SECRET,
          createdAt: '2020-01-03T00:00:00.000Z',
        },
      },
    })

    expect(JSON.stringify(written)).not.toContain(CONNECTION_SECRET)
    expect(JSON.stringify(written)).not.toContain(SECOND_CONNECTION_SECRET)
    const payload = await loadWalletSecretsPayload(testDb, walletId)
    expect(payload.descriptorWallets).toEqual(baseSecrets.descriptorWallets)
    expect(payload.lightningNwcConnections).toHaveLength(2)
    const preserved = payload.lightningNwcConnections.find((connection) => connection.id === 'conn-1')
    expect(preserved?.label).toBe('Conn 1')
    expect(preserved?.nwcSnapshot?.balanceSats).toBe(100)
    expect(preserved?.connectionString).toBe(CONNECTION_SECRET)
  })

  it('removes connections without touching descriptor payload', async () => {
    await applyLightningConnectionCommand({
      walletId,
      command: { kind: 'remove', connectionId: 'conn-1' },
    })

    const payload = await loadWalletSecretsPayload(testDb, walletId)
    expect(payload.lightningNwcConnections).toEqual([])
    expect(payload.descriptorWallets).toEqual(baseSecrets.descriptorWallets)
  })

  it('keeps a connection another writer added after the caller read the list', async () => {
    const readBeforeOtherWriter = await loadLightningConnectionsForWallet({ walletId })
    expect(readBeforeOtherWriter.map((connection) => connection.id)).toEqual(['conn-1'])
    expect(JSON.stringify(readBeforeOtherWriter)).not.toContain(CONNECTION_SECRET)
    await updateWalletSecretsPayloadWithRetry({
      walletDb: testDb,
      walletId,
      transform: (payload) => ({
        ...payload,
        lightningNwcConnections: [...payload.lightningNwcConnections, secondStoredConnection()],
      }),
    })

    await applyLightningConnectionCommand({
      walletId,
      command: { kind: 'rename', connectionId: 'conn-1', label: 'Conn 1 renamed' },
    })

    const payload = await loadWalletSecretsPayload(testDb, walletId)
    expect(payload.lightningNwcConnections.map((connection) => connection.id)).toEqual([
      'conn-1',
      'conn-2',
    ])
    expect(payload.lightningNwcConnections[0]?.label).toBe('Conn 1 renamed')
    expect(payload.lightningNwcConnections[0]?.nwcSnapshot?.balanceSats).toBe(100)
    expect(payload.lightningNwcConnections[1]?.connectionString).toBe(SECOND_CONNECTION_SECRET)
  })

  it('returns the public connection list it wrote', async () => {
    const written = await applyLightningConnectionCommand({
      walletId,
      command: { kind: 'rename', connectionId: 'conn-1', label: 'Conn 1 renamed' },
    })

    expect(written.map((connection) => connection.id)).toEqual(['conn-1'])
    expect(written.every((connection) => connection.walletId === walletId)).toBe(true)
    expect(written[0]?.config).toEqual({ type: 'nwc' })
    expect(JSON.stringify(written)).not.toContain('nostr+walletconnect://')
  })
})
