import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { LightningService } from '@/workers/lightning/api'

const exposedService = vi.hoisted(() => ({
  current: null as LightningService | null,
}))

vi.mock('comlink', () => ({
  expose: (service: LightningService) => {
    exposedService.current = service
  },
  wrap: <T>(port: T) => port,
  proxy: <T>(value: T) => value,
  transfer: <T>(value: T) => value,
}))

vi.mock('@/workers/lightning/nwc-client', () => ({
  createBackendService: () => ({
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
      return { preimage: 'preimage' }
    },
    async testConnection() {
      return { ok: true as const, walletName: 'Hub', lightningNetworkMode: 'signet' as const }
    },
  }),
  fetchNwcChainTipBlockHeight: async () => 100,
}))

import { resetLightningSessionServiceForTests } from '@/workers/lightning/session'
import '@/workers/lightning/worker'

beforeEach(() => {
  resetLightningSessionServiceForTests()
})

const NWC_SECRET =
  'nostr+walletconnect://probe-secret?relay=wss%3A%2F%2Frelay.example.com&secret=probe-secret'

function payloadJson(): string {
  return JSON.stringify({
    descriptorWallets: [
      {
        network: 'signet',
        addressType: 'taproot',
        accountId: 0,
        externalDescriptor: 'tr(xpub-probe/0/*)',
        internalDescriptor: 'tr(xpub-probe/1/*)',
        changeSet: '{}',
        fullScanDone: false,
      },
    ],
    lightningNwcConnections: [
      {
        id: 'conn-1',
        label: 'conn-1',
        networkMode: 'signet',
        connectionString: NWC_SECRET,
        createdAt: '2020-01-01T00:00:00.000Z',
      },
    ],
    arkadeAccounts: [],
    activeArkadeAccountIdByNetwork: {},
    barkAccounts: [],
  })
}

describe('lightning worker session', () => {
  it('worker reuses the session cache across calls', async () => {
    const service = exposedService.current
    if (service == null) {
      throw new Error('Lightning worker service was not exposed')
    }
    const decrypt = vi.fn(async () => payloadJson())
    await service.setSecretsPort({
      beginSession: async () => undefined,
      endSession: async () => undefined,
      isSessionActive: async () => true,
      decrypt,
      encrypt: async () => {
        throw new Error('encrypt is not used by balance reads')
      },
    } as unknown as MessagePort)
    await service.setEncryptedWalletSecretsHost({
      readEncryptedPayload: async () => ({
        ciphertext: new Uint8Array([1]),
        iv: new Uint8Array(12),
        salt: new Uint8Array(16),
        kdfPhc: 'test',
      }),
      updateEncryptedPayload: async () => undefined,
    })

    const params = { walletId: 1, connectionId: 'conn-1' }
    await service.getBalance(params)
    await service.listPayments(params)

    expect(decrypt).toHaveBeenCalledTimes(1)
  })
})