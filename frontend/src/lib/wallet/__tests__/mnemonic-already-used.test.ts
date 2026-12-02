import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import type { Kysely } from 'kysely'
import type { Database } from '@/db/schema'
import { createTestDatabase } from '@/db/test-helpers'
import {
  beginWalletSecretsSession,
  endWalletSecretsSession,
} from '@/lib/wallet/wallet-secrets-session'
import { TEST_MNEMONIC_12 } from '@/test-utils/test-providers'
import type { WalletSecrets } from '@/lib/wallet/wallet-domain-types'

const heldEncryptionWorker = vi.hoisted(() => ({
  current: null as {
    decryptData: (encrypted: unknown) => Promise<string>
  } | null,
}))

vi.mock('@/workers/encryption-factory', async () => {
  const { getMockEncryptionWorker } = await import('@/db/__tests__/mock-encryption-worker')
  const encryptionWorker = getMockEncryptionWorker()
  heldEncryptionWorker.current = encryptionWorker
  return {
    getEncryptionWorker: () => encryptionWorker,
  }
})

import { saveWalletSecrets } from '@/db/wallet-persistence'
import {
  findWalletWithSameMnemonic,
  StoredMnemonicUndecryptableError,
} from '@/lib/wallet/mnemonic-already-used'

const OTHER_MNEMONIC =
  'zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo wrong'

function secretsWithMnemonic(mnemonic: string): WalletSecrets {
  return {
    mnemonic,
    descriptorWallets: [],
    lightningNwcConnections: [],
    arkadeAccounts: [],
    activeArkadeAccountIdByNetwork: {},
    barkAccounts: [],
  }
}

describe('findWalletWithSameMnemonic', () => {
  let walletDb: Kysely<Database>
  const password = 'test-password-12345'

  beforeEach(async () => {
    walletDb = await createTestDatabase()
    await beginWalletSecretsSession(password)
  })

  afterEach(async () => {
    await endWalletSecretsSession()
    await walletDb.destroy()
  })

  async function insertWallet(name: string): Promise<number> {
    const inserted = await walletDb
      .insertInto('wallets')
      .values({ name, created_at: new Date().toISOString() })
      .executeTakeFirstOrThrow()
    return Number(inserted.insertId)
  }

  it('returns null when no wallet stores a mnemonic', async () => {
    await insertWallet('Empty')

    await expect(findWalletWithSameMnemonic(walletDb, TEST_MNEMONIC_12)).resolves.toBeNull()
  })

  it('returns null when the stored mnemonic is different', async () => {
    const walletId = await insertWallet('Other')
    await saveWalletSecrets({
      walletDb,
      walletId,
      secrets: secretsWithMnemonic(OTHER_MNEMONIC),
    })

    await expect(findWalletWithSameMnemonic(walletDb, TEST_MNEMONIC_12)).resolves.toBeNull()
  })

  it('returns the wallet when casing and whitespace differ', async () => {
    const walletId = await insertWallet('Savings')
    await saveWalletSecrets({
      walletDb,
      walletId,
      secrets: secretsWithMnemonic(TEST_MNEMONIC_12),
    })
    const pastedMnemonic = `  ${TEST_MNEMONIC_12.toUpperCase().split(' ').join('   ')}  `
    const decryptData = vi.spyOn(heldEncryptionWorker.current!, 'decryptData')

    await expect(findWalletWithSameMnemonic(walletDb, pastedMnemonic)).resolves.toEqual({
      walletId,
      name: 'Savings',
    })
    expect(decryptData).not.toHaveBeenCalled()
  })

  it('rejects when an existing mnemonic cannot be decrypted', async () => {
    const walletId = await insertWallet('Savings')
    await saveWalletSecrets({
      walletDb,
      walletId,
      secrets: secretsWithMnemonic(TEST_MNEMONIC_12),
    })
    await walletDb
      .updateTable('wallet_secrets')
      .set({ mnemonic_encrypted_data: new Uint8Array(32) })
      .where('wallet_id', '=', walletId)
      .execute()

    const duplicateCheck = findWalletWithSameMnemonic(walletDb, OTHER_MNEMONIC)

    await expect(duplicateCheck).rejects.toBeInstanceOf(StoredMnemonicUndecryptableError)
    await expect(duplicateCheck).rejects.toMatchObject({
      walletId,
      walletName: 'Savings',
    })
  })

  it('names the wallet by id when its name cannot be read', async () => {
    const walletId = await insertWallet('Savings')
    await saveWalletSecrets({
      walletDb,
      walletId,
      secrets: secretsWithMnemonic(TEST_MNEMONIC_12),
    })
    await walletDb
      .updateTable('wallet_secrets')
      .set({ mnemonic_encrypted_data: new Uint8Array(32) })
      .where('wallet_id', '=', walletId)
      .execute()
    await walletDb.deleteFrom('wallets').where('wallet_id', '=', walletId).execute()

    const duplicateCheck = findWalletWithSameMnemonic(walletDb, OTHER_MNEMONIC)

    await expect(duplicateCheck).rejects.toBeInstanceOf(StoredMnemonicUndecryptableError)
    await expect(duplicateCheck).rejects.toMatchObject({ walletId, walletName: null })
    await expect(duplicateCheck).rejects.toThrow(/name could not be read/)
  })

  it('names the wallet by id when reading its name throws', async () => {
    const walletId = await insertWallet('Savings')
    await saveWalletSecrets({
      walletDb,
      walletId,
      secrets: secretsWithMnemonic(TEST_MNEMONIC_12),
    })
    await walletDb
      .updateTable('wallet_secrets')
      .set({ mnemonic_encrypted_data: new Uint8Array(32) })
      .where('wallet_id', '=', walletId)
      .execute()

    const duplicateCheck = findWalletWithSameMnemonic(
      walletDbWithFailingNameLookup(walletDb),
      OTHER_MNEMONIC,
    )

    await expect(duplicateCheck).rejects.toMatchObject({ walletId, walletName: null })
  })
})

/** Wallet secrets stay readable. Only the wallets table, which holds the name, fails. */
function walletDbWithFailingNameLookup(walletDb: Kysely<Database>): Kysely<Database> {
  return new Proxy(walletDb, {
    get(target, property, receiver) {
      if (property !== 'selectFrom') {
        return Reflect.get(target, property, receiver)
      }
      return (tableName: string) => {
        if (tableName === 'wallets') {
          throw new Error('SQLITE_CORRUPT: wallets table is unreadable')
        }
        return target.selectFrom(tableName as 'wallet_secrets')
      }
    },
  })
}
