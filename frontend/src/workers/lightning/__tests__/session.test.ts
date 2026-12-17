import { describe, expect, it, vi } from 'vitest'
import type { WalletSecretsPayload } from '@/lib/wallet/wallet-domain-types'
import { createLightningSessionService } from '@/workers/lightning/session'
import type { LightningSessionDeps } from '@/workers/lightning/session'
import type { EncryptedBlob } from '@/lib/shared/encrypted-blob-types'

const NWC_SECRET =
  'nostr+walletconnect://probe-secret?relay=wss%3A%2F%2Frelay.example.com&secret=probe-secret'
const DESCRIPTOR = 'tr(xpub-probe/0/*)'

function payloadFixture(
  connections: WalletSecretsPayload['lightningNwcConnections'],
): WalletSecretsPayload {
  return {
    descriptorWallets: [
      {
        network: 'signet',
        addressType: 'taproot',
        accountId: 0,
        externalDescriptor: DESCRIPTOR,
        internalDescriptor: 'tr(xpub-probe/1/*)',
        changeSet: '{}',
        fullScanDone: false,
      },
    ],
    lightningNwcConnections: connections,
    arkadeAccounts: [],
    activeArkadeAccountIdByNetwork: {},
    barkAccounts: [],
  }
}

function storedConnection(
  id: string,
  overrides: Partial<WalletSecretsPayload['lightningNwcConnections'][number]> = {},
) {
  return {
    id,
    label: id,
    networkMode: 'signet' as const,
    connectionString: NWC_SECRET,
    createdAt: '2020-01-01T00:00:00.000Z',
    ...overrides,
  }
}

const encryptedBlob: EncryptedBlob = {
  ciphertext: new Uint8Array([1]),
  iv: new Uint8Array(12),
  salt: new Uint8Array(16),
  kdfPhc: 'test',
}

type MemorySessionOptions = {
  payInvoice?: () => Promise<{ preimage: string }>
}

function memorySession(initial: WalletSecretsPayload, options: MemorySessionOptions = {}) {
  let current = initial
  const decrypt = vi.fn(async () => JSON.stringify(current))
  const encrypt = vi.fn(async (plaintext: string) => {
    current = JSON.parse(plaintext) as WalletSecretsPayload
    return encryptedBlob
  })
  const seenConnectionStrings: string[] = []
  const closedConnectionStrings: string[] = []
  const deps: LightningSessionDeps = {
    secretsProxy: {
      beginSession: async () => undefined,
      endSession: async () => undefined,
      isSessionActive: async () => true,
      decrypt,
      encrypt,
    },
    encryptedHost: {
      readEncryptedPayload: async () => encryptedBlob,
      updateEncryptedPayload: async (_walletId, transform) => {
        await transform(encryptedBlob)
      },
    },
    e2eMockHost: null,
    createBackendService: (config) => {
      seenConnectionStrings.push(config.connectionString)
      return {
        async getBalance() {
          return { balanceSats: 10 }
        },
        async listPayments() {
          return []
        },
        async createInvoice() {
          return { bolt11: 'lnbc1invoice', paymentHash: 'hash' }
        },
        async payInvoice() {
          return options.payInvoice != null ? options.payInvoice() : { preimage: 'preimage' }
        },
        async testConnection() {
          return { ok: true as const, walletName: 'Hub', lightningNetworkMode: 'signet' as const }
        },
        async getChainTipBlockHeight() {
          return 100
        },
        close() {
          closedConnectionStrings.push(config.connectionString)
        },
      }
    },
  }
  return {
    service: createLightningSessionService(deps),
    decrypt,
    encrypt,
    seenConnectionStrings,
    closedConnectionStrings,
    current: () => current,
    replaceStoredPayload: (next: WalletSecretsPayload) => {
      current = next
    },
  }
}

describe('lightning session payload', () => {
  it('returns snapshots without the connection secret', async () => {
    const { service } = memorySession(
      payloadFixture([
        storedConnection('conn-1', {
          nwcSnapshot: {
            balanceSats: 40,
            balanceUpdatedAt: '2020-01-02T00:00:00.000Z',
            payments: [],
            paymentsUpdatedAt: '2020-01-02T00:00:00.000Z',
          },
        }),
      ]),
    )

    const snapshots = await service.readNwcSnapshots(1)
    const oneSnapshot = await service.readNwcSnapshot({ walletId: 1, connectionId: 'conn-1' })

    expect(snapshots['conn-1']?.balanceSats).toBe(40)
    expect(oneSnapshot?.balanceSats).toBe(40)
    expect(JSON.stringify(snapshots)).not.toContain(NWC_SECRET)
    expect(JSON.stringify(oneSnapshot)).not.toContain(NWC_SECRET)
  })

  it('patches a snapshot without returning the payload or the connection secret', async () => {
    const session = memorySession(payloadFixture([storedConnection('conn-1')]))

    const result = await session.service.applyNwcSnapshotPatches({
      walletId: 1,
      patches: [
        {
          connectionId: 'conn-1',
          balance: { balanceSats: 77, balanceUpdatedAt: '2020-01-04T00:00:00.000Z' },
        },
      ],
    })

    expect(result).toBeUndefined()
    const written = session.encrypt.mock.calls[0]?.[0] ?? ''
    const parsed = JSON.parse(written) as WalletSecretsPayload
    expect(parsed.lightningNwcConnections[0]?.nwcSnapshot?.balanceSats).toBe(77)
    expect(parsed.lightningNwcConnections[0]?.connectionString).toBe(NWC_SECRET)
    expect(parsed.descriptorWallets[0]?.externalDescriptor).toBe(DESCRIPTOR)
  })

  it('does not decrypt when the snapshot patch list is empty', async () => {
    const session = memorySession(payloadFixture([storedConnection('conn-1')]))

    await session.service.applyNwcSnapshotPatches({ walletId: 1, patches: [] })

    expect(session.decrypt).not.toHaveBeenCalled()
    expect(session.encrypt).not.toHaveBeenCalled()
  })

  it('returns public connection views and keeps secrets in the encrypted payload', async () => {
    const session = memorySession(
      payloadFixture([
        storedConnection('conn-1', {
          label: 'Conn 1',
          nwcSnapshot: {
            balanceSats: 5,
            balanceUpdatedAt: '2020-01-02T00:00:00.000Z',
            payments: [],
            paymentsUpdatedAt: '2020-01-02T00:00:00.000Z',
          },
        }),
        storedConnection('conn-2', { label: 'Conn 2', connectionString: `${NWC_SECRET}-2` }),
      ]),
    )

    const renamed = await session.service.renameLightningConnection({
      walletId: 4,
      connectionId: 'conn-1',
      label: 'Conn 1 renamed',
    })

    expect(renamed.map((connection) => connection.id)).toEqual(['conn-1', 'conn-2'])
    expect(renamed[0]?.label).toBe('Conn 1 renamed')
    expect(JSON.stringify(renamed)).not.toContain(NWC_SECRET)
    expect(session.current().lightningNwcConnections[0]?.connectionString).toBe(NWC_SECRET)
    expect(session.current().lightningNwcConnections[0]?.nwcSnapshot?.balanceSats).toBe(5)
    expect(session.current().lightningNwcConnections[1]?.connectionString).toBe(`${NWC_SECRET}-2`)
    expect(session.current().descriptorWallets[0]?.externalDescriptor).toBe(DESCRIPTOR)
  })

  it('keeps NWC results free of the stored connection secret', async () => {
    const session = memorySession(payloadFixture([storedConnection('conn-1')]))
    const params = { walletId: 1, connectionId: 'conn-1' }

    const balance = await session.service.getBalance(params)
    const payments = await session.service.listPayments(params)
    const invoice = await session.service.createInvoice({ ...params, amountSats: 21, memo: 'hi' })
    const payment = await session.service.payInvoice({ ...params, bolt11: 'lnbc1pay' })
    const blockHeight = await session.service.getChainTipBlockHeight(params)
    const tested = await session.service.testConnection(NWC_SECRET)

    for (const result of [balance, payments, invoice, payment, blockHeight, tested]) {
      expect(JSON.stringify(result)).not.toContain(NWC_SECRET)
      expect(JSON.stringify(result)).not.toContain('probe-secret')
    }
    expect(session.seenConnectionStrings).toContain(NWC_SECRET)
    expect(tested).toEqual({ ok: true, walletName: 'Hub', lightningNetworkMode: 'signet' })
  })

  it('a second getBalance does not decrypt again', async () => {
    const session = memorySession(payloadFixture([storedConnection('conn-1')]))
    const params = { walletId: 1, connectionId: 'conn-1' }

    await session.service.getBalance(params)
    await session.service.getBalance(params)

    expect(session.decrypt).toHaveBeenCalledTimes(1)
  })

  it('repeated NWC reads decrypt the payload once', async () => {
    const session = memorySession(payloadFixture([storedConnection('conn-1')]))
    const params = { walletId: 1, connectionId: 'conn-1' }

    await session.service.getBalance(params)
    await session.service.listPayments(params)
    await session.service.getChainTipBlockHeight(params)

    expect(session.decrypt).toHaveBeenCalledTimes(1)
    expect(session.seenConnectionStrings).toEqual([NWC_SECRET])
    expect(session.closedConnectionStrings).toEqual([])
  })

  it('closes the cached NWC backend when the connection is removed', async () => {
    const session = memorySession(payloadFixture([storedConnection('conn-1')]))
    const params = { walletId: 1, connectionId: 'conn-1' }

    await session.service.getBalance(params)
    await session.service.listPayments(params)
    await session.service.removeLightningConnection({ walletId: 1, connectionId: 'conn-1' })

    expect(session.seenConnectionStrings).toEqual([NWC_SECRET])
    expect(session.closedConnectionStrings).toEqual([NWC_SECRET])
  })

  it('closes the previous NWC backend when the stored URI changes', async () => {
    const session = memorySession(payloadFixture([storedConnection('conn-1')]))
    const nextSecret = `${NWC_SECRET}-next`

    await session.service.getBalance({ walletId: 1, connectionId: 'conn-1' })
    await session.service.addLightningConnection({
      walletId: 1,
      connection: {
        id: 'conn-1',
        label: 'Hub',
        networkMode: 'signet',
        connectionString: nextSecret,
        createdAt: '2020-01-02T00:00:00.000Z',
      },
    })
    await session.service.getBalance({ walletId: 1, connectionId: 'conn-1' })

    expect(session.closedConnectionStrings).toEqual([NWC_SECRET])
    expect(session.seenConnectionStrings).toEqual([NWC_SECRET, nextSecret])
  })

  it('closes the NWC backend opened to test a pasted URI', async () => {
    const session = memorySession(payloadFixture([]))

    await session.service.testConnection(NWC_SECRET)

    expect(session.seenConnectionStrings).toEqual([NWC_SECRET])
    expect(session.closedConnectionStrings).toEqual([NWC_SECRET])
  })

  it('add then NWC read does not decrypt again', async () => {
    const session = memorySession(payloadFixture([]))

    await session.service.addLightningConnection({
      walletId: 1,
      connection: {
        id: 'conn-1',
        label: 'Hub',
        networkMode: 'signet',
        connectionString: NWC_SECRET,
        createdAt: '2020-01-01T00:00:00.000Z',
      },
    })
    const decryptsAfterAdd = session.decrypt.mock.calls.length

    await session.service.getBalance({ walletId: 1, connectionId: 'conn-1' })

    expect(session.decrypt).toHaveBeenCalledTimes(decryptsAfterAdd)
    expect(session.seenConnectionStrings).toEqual([NWC_SECRET])
  })

  it('removed connection is not decrypted again', async () => {
    const session = memorySession(payloadFixture([storedConnection('conn-1')]))
    const params = { walletId: 1, connectionId: 'conn-1' }

    await session.service.getBalance(params)
    await session.service.removeLightningConnection({ walletId: 1, connectionId: 'conn-1' })
    const decryptsAfterRemove = session.decrypt.mock.calls.length

    await expect(session.service.getBalance(params)).rejects.toThrow(
      'Lightning connection not found',
    )

    expect(session.decrypt).toHaveBeenCalledTimes(decryptsAfterRemove)
    expect(session.seenConnectionStrings).toEqual([NWC_SECRET])
  })

  it('readNwcSnapshot works without the service as this', async () => {
    const session = memorySession(
      payloadFixture([
        storedConnection('conn-1', {
          nwcSnapshot: {
            balanceSats: 12,
            balanceUpdatedAt: '2020-01-02T00:00:00.000Z',
            payments: [],
            paymentsUpdatedAt: '2020-01-02T00:00:00.000Z',
          },
        }),
      ]),
    )
    const { readNwcSnapshot } = session.service

    const snapshot = await readNwcSnapshot({ walletId: 1, connectionId: 'conn-1' })

    expect(snapshot?.balanceSats).toBe(12)
  })

  it("a removed connection's client closes only after its in-flight call settles", async () => {
    let releasePayment: () => void = () => undefined
    const session = memorySession(payloadFixture([storedConnection('conn-1')]), {
      payInvoice: () =>
        new Promise((resolve) => {
          releasePayment = () => resolve({ preimage: 'preimage' })
        }),
    })
    const params = { walletId: 1, connectionId: 'conn-1' }

    const payment = session.service.payInvoice({ ...params, bolt11: 'lnbc1pay' })
    await vi.waitFor(() => expect(session.seenConnectionStrings).toEqual([NWC_SECRET]))
    await session.service.removeLightningConnection(params)

    expect(session.closedConnectionStrings).toEqual([])

    releasePayment()
    await expect(payment).resolves.toEqual({ preimage: 'preimage' })
    expect(session.closedConnectionStrings).toEqual([NWC_SECRET])
  })

  it("reading another wallet closes the previous wallet's idle clients", async () => {
    const session = memorySession(payloadFixture([storedConnection('conn-1')]))

    await session.service.getBalance({ walletId: 1, connectionId: 'conn-1' })
    await session.service.getBalance({ walletId: 2, connectionId: 'conn-1' })

    expect(session.seenConnectionStrings).toEqual([NWC_SECRET, NWC_SECRET])
    expect(session.closedConnectionStrings).toEqual([NWC_SECRET])
  })

  it("forgetLightningWallet closes the wallet's clients and drops its connection strings", async () => {
    const session = memorySession(payloadFixture([storedConnection('conn-1')]))
    const params = { walletId: 1, connectionId: 'conn-1' }
    await session.service.getBalance(params)

    await session.service.forgetLightningWallet(1)

    expect(session.closedConnectionStrings).toEqual([NWC_SECRET])
    await session.service.getBalance(params)
    expect(session.decrypt).toHaveBeenCalledTimes(2)
  })

  it('a connection id missing from the cache re-reads the payload once', async () => {
    const session = memorySession(payloadFixture([storedConnection('conn-1')]))
    await session.service.getBalance({ walletId: 1, connectionId: 'conn-1' })
    session.replaceStoredPayload(
      payloadFixture([
        storedConnection('conn-1'),
        storedConnection('conn-2', { connectionString: `${NWC_SECRET}-2` }),
      ]),
    )

    await expect(
      session.service.getBalance({ walletId: 1, connectionId: 'conn-2' }),
    ).resolves.toEqual({ balanceSats: 10 })
    expect(session.decrypt).toHaveBeenCalledTimes(2)

    await expect(
      session.service.getBalance({ walletId: 1, connectionId: 'conn-3' }),
    ).rejects.toThrow('Lightning connection not found')
    expect(session.decrypt).toHaveBeenCalledTimes(3)
  })
})
