import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Kysely } from 'kysely'
import type { Database } from '../schema'
import { createTestDatabase } from '../test-helpers'
import { TEST_MNEMONIC_12 } from '@/test-utils/test-providers'
import {
  beginWalletSecretsSession,
  endWalletSecretsSession,
} from '@/lib/wallet/wallet-secrets-session'

vi.mock('@/workers/encryption-factory', async () => {
  const { getMockEncryptionWorker } = await import('./mock-encryption-worker')
  return {
    getEncryptionWorker: () => getMockEncryptionWorker(),
  }
})

import { saveWalletSecrets } from '../wallet-persistence'
import { loadWalletSecrets } from './wallet-secrets-plaintext'
import { getMockEncryptionWorker } from './mock-encryption-worker'

describe('wallet secrets schema boundary', () => {
  let walletDb: Kysely<Database>
  let walletId: number

  beforeEach(async () => {
    walletDb = await createTestDatabase()
    await beginWalletSecretsSession('schema-boundary-password')
    const walletInsert = await walletDb
      .insertInto('wallets')
      .values({ name: 'Schema Boundary Wallet', created_at: new Date().toISOString() })
      .executeTakeFirstOrThrow()
    walletId = Number(walletInsert.insertId)
    await saveWalletSecrets({
      walletDb,
      walletId,
      secrets: {
        mnemonic: TEST_MNEMONIC_12,
        descriptorWallets: [],
        lightningNwcConnections: [],
      },
    })
  })

  afterEach(async () => {
    await endWalletSecretsSession()
    await walletDb.destroy()
  })

  it('rejects decrypted payload that fails schema validation', async () => {
    const invalidPayload = await getMockEncryptionWorker().encryptData(
      JSON.stringify({
        descriptorWallets: [{ network: 'testnet' }],
        lightningNwcConnections: [],
      }),
    )
    await walletDb
      .updateTable('wallet_secrets')
      .set({
        encrypted_data: invalidPayload.ciphertext,
        iv: invalidPayload.iv,
        salt: invalidPayload.salt,
        kdf_phc: invalidPayload.kdfPhc,
      })
      .where('wallet_id', '=', walletId)
      .execute()

    await expect(loadWalletSecrets(walletDb, walletId)).rejects.toThrow(
      'Invalid wallet secrets payload: schema validation failed',
    )
  })
})
