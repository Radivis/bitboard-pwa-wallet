import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockEnsureBumperSegwit0Row = vi.hoisted(() => vi.fn())
const mockUpdatePayload = vi.hoisted(() => vi.fn())

vi.mock('@/workers/secrets-channel', () => ({
  ensureSecretsChannel: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/db/database', () => ({
  ensureSchemaAndDataMigrated: vi.fn().mockResolvedValue(undefined),
  getDatabase: vi.fn(() => ({})),
}))

const mnemonicBlob = {
  ciphertext: new Uint8Array([4]),
  iv: new Uint8Array([5]),
  salt: new Uint8Array([6]),
  kdfPhc: 'mnemonic',
}

const currentPayloadBlob = {
  ciphertext: new Uint8Array([9]),
  iv: new Uint8Array([8]),
  salt: new Uint8Array([7]),
  kdfPhc: 'current-revision',
}

vi.mock('@/db/wallet-persistence', () => ({
  getWalletSecretsEncrypted: vi.fn(async () => ({
    mnemonic: mnemonicBlob,
    payload: currentPayloadBlob,
  })),
  updateWalletSecretsEncryptedPayloadWithRetry: (...args: unknown[]) =>
    mockUpdatePayload(...args),
}))

vi.mock('@/stores/cryptoStore', () => ({
  useCryptoStore: {
    getState: () => ({
      ensureBumperSegwit0Row: mockEnsureBumperSegwit0Row,
    }),
  },
}))

import { ensureSegwit0DescriptorRow } from '@/lib/wallet/ensure-segwit0-descriptor-row'

const existingRow = {
  externalDescriptor: 'wpkh(existing)',
  changeSet: '{"local":{}}',
  fullScanDone: true,
}

describe('LIFE-ARK-BUMP-02 ensureSegwit0DescriptorRow', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockUpdatePayload.mockImplementation(
      async ({ transform }: { transform: (payload: unknown) => Promise<unknown> }) => {
        await transform(currentPayloadBlob)
      },
    )
  })

  it('returns the existing SegWit-0 row without writing', async () => {
    mockEnsureBumperSegwit0Row.mockResolvedValue({
      encryptedPayloadToStore: null,
      bumperRow: existingRow,
    })

    const row = await ensureSegwit0DescriptorRow({
      walletId: 1,
      network: 'signet',
    })

    expect(row).toEqual(existingRow)
    expect(mockEnsureBumperSegwit0Row).toHaveBeenCalledWith({
      encryptedPayload: currentPayloadBlob,
      encryptedMnemonic: mnemonicBlob,
      network: 'signet',
    })
    const transform = mockUpdatePayload.mock.calls[0][0].transform as (
      payload: unknown,
    ) => Promise<unknown>
    await expect(transform(currentPayloadBlob)).resolves.toBeNull()
  })

  it('creates a missing row and returns the public descriptor plus hydrate fields', async () => {
    const createdBlob = {
      ciphertext: new Uint8Array([1]),
      iv: new Uint8Array([2]),
      salt: new Uint8Array([3]),
      kdfPhc: 'x',
    }
    const createdRow = {
      externalDescriptor: 'wpkh(new)',
      changeSet: '{"local":{"new":true}}',
      fullScanDone: false,
    }
    mockEnsureBumperSegwit0Row.mockResolvedValue({
      encryptedPayloadToStore: createdBlob,
      bumperRow: createdRow,
    })

    const row = await ensureSegwit0DescriptorRow({
      walletId: 1,
      network: 'signet',
    })

    expect(row).toEqual(createdRow)
    const transform = mockUpdatePayload.mock.calls[0][0].transform as (
      payload: unknown,
    ) => Promise<unknown>
    await expect(transform(currentPayloadBlob)).resolves.toBe(createdBlob)
  })

  it('CAS transform re-applies the ensure against the current payload blob', async () => {
    mockEnsureBumperSegwit0Row.mockResolvedValue({
      encryptedPayloadToStore: null,
      bumperRow: existingRow,
    })

    await ensureSegwit0DescriptorRow({
      walletId: 1,
      network: 'signet',
    })

    expect(mockEnsureBumperSegwit0Row).toHaveBeenCalledWith(
      expect.objectContaining({
        encryptedPayload: currentPayloadBlob,
      }),
    )
  })
})
