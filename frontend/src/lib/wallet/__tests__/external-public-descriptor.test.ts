import { beforeEach, describe, expect, it, vi } from 'vitest'

const readExternalPublicDescriptorForDescriptorWallet = vi.fn()

vi.mock('@/db/database', () => ({
  ensureSchemaAndDataMigrated: vi.fn(async () => undefined),
  getDatabase: vi.fn(() => ({})),
}))

vi.mock('@/workers/secrets-channel', () => ({
  ensureSecretsChannel: vi.fn(async () => undefined),
}))

vi.mock('@/stores/cryptoStore', () => ({
  useCryptoStore: {
    getState: () => ({
      readExternalPublicDescriptorForDescriptorWallet,
    }),
  },
}))

vi.mock('@/db/wallet-persistence', () => ({
  getWalletSecretsEncrypted: vi.fn(),
}))

vi.mock('@/db/encryption', () => ({
  sessionOpensCiphertext: vi.fn(),
  unwrapNearZeroSessionSecret: vi.fn(),
}))

import { sessionOpensCiphertext, unwrapNearZeroSessionSecret } from '@/db/encryption'
import { getWalletSecretsEncrypted } from '@/db/wallet-persistence'
import { loadExternalPublicDescriptorForDescriptorWallet } from '@/lib/wallet/external-public-descriptor'

const encryptedPayloadBlob = {
  ciphertext: new Uint8Array([1]),
  iv: new Uint8Array([2]),
  salt: new Uint8Array([3]),
  kdfPhc: 'argon2id',
}

const PUBLIC_DESCRIPTOR = "tr([73c5da0a/86'/1'/0']tpubDCexample/0/*)#checksum"

const descriptorWalletKey = {
  walletId: 1,
  network: 'signet',
  addressType: 'taproot',
  accountId: 0,
} as const

describe('loadExternalPublicDescriptorForDescriptorWallet', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getWalletSecretsEncrypted).mockResolvedValue({
      payload: encryptedPayloadBlob,
      mnemonic: encryptedPayloadBlob,
    })
    readExternalPublicDescriptorForDescriptorWallet.mockResolvedValue(PUBLIC_DESCRIPTOR)
  })

  it('reads the public descriptor via crypto worker', async () => {
    const result = await loadExternalPublicDescriptorForDescriptorWallet(descriptorWalletKey)

    expect(getWalletSecretsEncrypted).toHaveBeenCalledWith({}, 1)
    expect(readExternalPublicDescriptorForDescriptorWallet).toHaveBeenCalledWith({
      encryptedPayload: encryptedPayloadBlob,
      network: 'signet',
      addressType: 'taproot',
      accountId: 0,
    })
    expect(result).toBe(PUBLIC_DESCRIPTOR)
  })

  it('does not decrypt on the main thread', async () => {
    await loadExternalPublicDescriptorForDescriptorWallet(descriptorWalletKey)

    expect(sessionOpensCiphertext).not.toHaveBeenCalled()
    expect(unwrapNearZeroSessionSecret).not.toHaveBeenCalled()
  })
})
