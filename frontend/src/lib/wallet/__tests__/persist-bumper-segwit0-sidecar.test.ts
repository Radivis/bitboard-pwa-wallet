import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AddressType } from '@/lib/wallet/wallet-domain-types'

const mockPersistBumperSegwit0Sidecar = vi.hoisted(() => vi.fn())
const mockUpdatePayload = vi.hoisted(() => vi.fn())

vi.mock('@/workers/secrets-channel', () => ({
  ensureSecretsChannel: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/db/database', () => ({
  ensureSchemaAndDataMigrated: vi.fn().mockResolvedValue(undefined),
  getDatabase: vi.fn(() => ({})),
}))

const currentPayloadBlob = {
  ciphertext: new Uint8Array([9]),
  iv: new Uint8Array([8]),
  salt: new Uint8Array([7]),
  kdfPhc: 'current-revision',
}

vi.mock('@/db/wallet-persistence', () => ({
  getWalletSecretsEncrypted: vi.fn(async () => ({
    payload: currentPayloadBlob,
  })),
  updateWalletSecretsEncryptedPayloadWithRetry: (...args: unknown[]) =>
    mockUpdatePayload(...args),
}))

vi.mock('@/stores/cryptoStore', () => ({
  useCryptoStore: {
    getState: () => ({
      persistBumperSegwit0Sidecar: mockPersistBumperSegwit0Sidecar,
    }),
  },
}))

import { persistBumperSegwit0SidecarIfAllowed } from '@/lib/wallet/persist-bumper-segwit0-sidecar'

describe('LIFE-ARK-BUMP-03 persistBumperSegwit0SidecarIfAllowed', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockUpdatePayload.mockImplementation(
      async ({ transform }: { transform: (payload: unknown) => Promise<unknown> }) => {
        await transform(currentPayloadBlob)
      },
    )
  })

  it('does not persist when SegWit-0 is the crypto slot', async () => {
    const persisted = await persistBumperSegwit0SidecarIfAllowed({
      walletId: 3,
      network: 'signet',
      changesetJson: '{"local":{}}',
      markFullScanDone: true,
      loadedAddressType: AddressType.SegWit,
      loadedAccountId: 0,
    })

    expect(persisted).toBe(false)
    expect(mockUpdatePayload).not.toHaveBeenCalled()
    expect(mockPersistBumperSegwit0Sidecar).not.toHaveBeenCalled()
  })

  it('persists SegWit-0 when Taproot is loaded and the worker returns ciphertext', async () => {
    const nextBlob = {
      ciphertext: new Uint8Array([1]),
      iv: new Uint8Array([2]),
      salt: new Uint8Array([3]),
      kdfPhc: 'next',
    }
    mockPersistBumperSegwit0Sidecar.mockResolvedValue(nextBlob)

    const persisted = await persistBumperSegwit0SidecarIfAllowed({
      walletId: 3,
      network: 'signet',
      changesetJson: '{"local":{"sidecar":true}}',
      markFullScanDone: true,
      lastSuccessfulEsploraSyncAt: '2026-01-01T00:00:00.000Z',
      loadedAddressType: AddressType.Taproot,
      loadedAccountId: 0,
    })

    expect(persisted).toBe(true)
    expect(mockPersistBumperSegwit0Sidecar).toHaveBeenCalledTimes(2)
    expect(mockPersistBumperSegwit0Sidecar).toHaveBeenCalledWith({
      encryptedPayload: currentPayloadBlob,
      network: 'signet',
      changesetJson: '{"local":{"sidecar":true}}',
      markFullScanDone: true,
      lastSuccessfulEsploraSyncAt: '2026-01-01T00:00:00.000Z',
    })
    const transform = mockUpdatePayload.mock.calls[0][0].transform as (
      payload: unknown,
    ) => Promise<unknown>
    await expect(transform(currentPayloadBlob)).resolves.toBe(nextBlob)
  })

  it('persistBumperSegwit0SidecarIfAllowed_skips_stale_export', async () => {
    mockPersistBumperSegwit0Sidecar.mockResolvedValue(null)

    const persisted = await persistBumperSegwit0SidecarIfAllowed({
      walletId: 3,
      network: 'signet',
      changesetJson: '{"local":{"stale":true}}',
      markFullScanDone: true,
      lastSuccessfulEsploraSyncAt: '2026-09-22T11:00:00.000Z',
      loadedAddressType: AddressType.Taproot,
      loadedAccountId: 0,
    })

    expect(persisted).toBe(false)
    expect(mockPersistBumperSegwit0Sidecar).toHaveBeenCalledTimes(1)
    expect(mockUpdatePayload).not.toHaveBeenCalled()
  })
})
