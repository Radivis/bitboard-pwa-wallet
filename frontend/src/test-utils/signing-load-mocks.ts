import { vi } from 'vitest'
import type { EncryptedBlobForDb } from '@/workers/crypto-api'

type ImportOriginal = <T>() => Promise<T>

/** Mnemonic ciphertext that wallet-load tests expect `loadWallet` to receive. */
export const TEST_ENCRYPTED_MNEMONIC: EncryptedBlobForDb = {
  ciphertext: new Uint8Array([4]),
  iv: new Uint8Array(12),
  salt: new Uint8Array(16),
  kdfPhc: 'kdf',
}

/** `vi.mock('@/db/database', …)` factory: the real module with a stub `getDatabase`. */
export async function databaseModuleWithStubConnection(importOriginal: ImportOriginal) {
  const actual = await importOriginal<typeof import('@/db/database')>()
  return { ...actual, getDatabase: () => ({}) }
}

/**
 * `vi.mock('@/db/wallet-persistence', …)` factory: the real module, with
 * `getWalletSecretsEncrypted` returning {@link TEST_ENCRYPTED_MNEMONIC}.
 */
export async function walletPersistenceModuleWithTestMnemonic(importOriginal: ImportOriginal) {
  const actual = await importOriginal<typeof import('@/db/wallet-persistence')>()
  return {
    ...actual,
    getWalletSecretsEncrypted: vi.fn(async () => ({
      mnemonic: TEST_ENCRYPTED_MNEMONIC,
      payload: TEST_ENCRYPTED_MNEMONIC,
    })),
  }
}
