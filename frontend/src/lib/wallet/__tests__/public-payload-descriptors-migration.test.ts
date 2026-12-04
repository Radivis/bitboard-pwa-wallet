import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Kysely } from 'kysely'
import type { Database } from '@/db/schema'
import { createTestDatabase } from '@/db/test-helpers'
import {
  beginWalletSecretsSession,
  endWalletSecretsSession,
} from '@/lib/wallet/wallet-secrets-session'

const toPublicDescriptor = vi.hoisted(() => vi.fn(async (descriptor: string) => descriptor))

vi.mock('@/stores/cryptoStore', () => ({
  useCryptoStore: {
    getState: () => ({
      migrateWalletSecretsPayload: async (params: unknown) => {
        const { migrateWalletSecretsPayloadWithMockSession } = await import(
          '@/db/data-migrations/__tests__/migrate-wallet-secrets-payload-with-mock-session'
        )
        return migrateWalletSecretsPayloadWithMockSession(
          toPublicDescriptor,
          params as Parameters<typeof migrateWalletSecretsPayloadWithMockSession>[1],
        )
      },
    }),
  },
}))

vi.mock('@/workers/encryption-factory', async () => {
  const { getMockEncryptionWorker } = await import('@/db/__tests__/mock-encryption-worker')
  return {
    getEncryptionWorker: () => getMockEncryptionWorker(),
  }
})

vi.mock('@/db/migrations/retry-async', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/db/migrations/retry-async')>()
  return { ...actual, SCHEMA_MIGRATION_RETRY_DELAY_MS: 0 }
})

import { saveWalletSecrets } from '@/db/wallet-persistence'
import { loadWalletSecretsPayload } from '@/db/__tests__/wallet-secrets-plaintext'
import {
  MUTINYNET_ARKADE_OPERATOR_URL_REPAIR_DATA_MIGRATION_NAME,
  PUBLIC_PAYLOAD_DESCRIPTORS_DATA_MIGRATION_NAME,
  SIGNET_MUTINYNET_CHAIN_REPAIR_DATA_MIGRATION_NAME,
  SIGNET_NETWORK_SPLIT_DATA_MIGRATION_NAME,
} from '@/db/data-migrations/data-migration-names'
import { runPendingWalletDataMigrations } from '@/db/data-migrations/run-pending-wallet-data-migrations'
import { recordWalletDataMigrationsApplied } from '@/db/data-migrations/wallet-data-migration-markers'
import { AddressType, type WalletSecretsPayload } from '@/lib/wallet/wallet-domain-types'
import { TEST_MNEMONIC_12 } from '@/test-utils/test-providers'

const SESSION_PASSWORD = 'test-password-12345'

const PRIVATE_EXTERNAL =
  "wpkh(xprv9s21ZrQH143K3GJpoapnV8SFfukcVBSfeCficPSGfubmSFDxo1kuHnLisriDvSnRRuL2Qrg5ggqHKNVpxR86QEC8w35uxmGoggxtQTPvfUu/84'/0'/0'/0/*)"
const PRIVATE_INTERNAL =
  "wpkh(xprv9s21ZrQH143K3GJpoapnV8SFfukcVBSfeCficPSGfubmSFDxo1kuHnLisriDvSnRRuL2Qrg5ggqHKNVpxR86QEC8w35uxmGoggxtQTPvfUu/84'/0'/0'/1/*)"
const PUBLIC_EXTERNAL =
  "wpkh([73c5da0a/84'/0'/0']xpub6CatWdiZiodmUeTDp8LT5or8nmbKNcuyvz7WyksVFkKB4RHwCD3XyuvPEbvqAQY3rAPshWcMLoP2fMFMKHPJ4ZeZXYVUhLv1VMrjPC7PW6V/0/*)#wc3n3van"
const PUBLIC_INTERNAL =
  "wpkh([73c5da0a/84'/0'/0']xpub6CatWdiZiodmUeTDp8LT5or8nmbKNcuyvz7WyksVFkKB4RHwCD3XyuvPEbvqAQY3rAPshWcMLoP2fMFMKHPJ4ZeZXYVUhLv1VMrjPC7PW6V/1/*)#internal"

const SHIPPED_MIGRATION_NAMES = [
  SIGNET_NETWORK_SPLIT_DATA_MIGRATION_NAME,
  MUTINYNET_ARKADE_OPERATOR_URL_REPAIR_DATA_MIGRATION_NAME,
  SIGNET_MUTINYNET_CHAIN_REPAIR_DATA_MIGRATION_NAME,
]

function payloadWithDescriptors(
  externalDescriptor: string,
  internalDescriptor: string,
): WalletSecretsPayload {
  return {
    descriptorWallets: [
      {
        network: 'bitcoin',
        addressType: AddressType.SegWit,
        accountId: 0,
        externalDescriptor,
        internalDescriptor,
        changeSet: '{}',
        fullScanDone: false,
      },
    ],
    lightningNwcConnections: [],
    arkadeAccounts: [],
    activeArkadeAccountIdByNetwork: {},
    barkAccounts: [],
  }
}

describe('public payload descriptor migration', () => {
  let walletDb: Kysely<Database>

  beforeEach(async () => {
    toPublicDescriptor.mockReset()
    toPublicDescriptor.mockImplementation(async (descriptor: string) => {
      if (descriptor === PRIVATE_EXTERNAL) return PUBLIC_EXTERNAL
      if (descriptor === PRIVATE_INTERNAL) return PUBLIC_INTERNAL
      return descriptor
    })
    walletDb = await createTestDatabase()
    await beginWalletSecretsSession(SESSION_PASSWORD)
  })

  afterEach(async () => {
    await endWalletSecretsSession()
    await walletDb.destroy()
  })

  async function insertSecrets(payload: WalletSecretsPayload): Promise<number> {
    const insertResult = await walletDb
      .insertInto('wallets')
      .values({ name: 'Main', created_at: new Date().toISOString() })
      .executeTakeFirstOrThrow()
    const walletId = Number(insertResult.insertId)
    await saveWalletSecrets({
      walletDb,
      walletId,
      secrets: { ...payload, mnemonic: TEST_MNEMONIC_12 },
    })
    return walletId
  }

  async function markerNames(walletId: number): Promise<string[]> {
    const markerRows = await walletDb
      .selectFrom('wallet_data_migrations')
      .select('migration_name')
      .where('wallet_id', '=', walletId)
      .orderBy('migration_name')
      .execute()
    return markerRows.map((markerRow) => markerRow.migration_name)
  }

  it('rewrites stored private descriptors to the public strings the worker returns', async () => {
    const walletId = await insertSecrets(payloadWithDescriptors(PRIVATE_EXTERNAL, PRIVATE_INTERNAL))

    await runPendingWalletDataMigrations(walletDb)

    const payload = await loadWalletSecretsPayload(walletDb, walletId)
    expect(payload.descriptorWallets[0].externalDescriptor).toBe(PUBLIC_EXTERNAL)
    expect(payload.descriptorWallets[0].internalDescriptor).toBe(PUBLIC_INTERNAL)
    expect(await markerNames(walletId)).toContain(PUBLIC_PAYLOAD_DESCRIPTORS_DATA_MIGRATION_NAME)
    expect(toPublicDescriptor).toHaveBeenCalledWith(PRIVATE_EXTERNAL)
    expect(toPublicDescriptor).toHaveBeenCalledWith(PRIVATE_INTERNAL)
  })

  it('leaves an already-public payload unchanged', async () => {
    const walletId = await insertSecrets(payloadWithDescriptors(PUBLIC_EXTERNAL, PUBLIC_INTERNAL))

    await runPendingWalletDataMigrations(walletDb)

    const payload = await loadWalletSecretsPayload(walletDb, walletId)
    expect(payload.descriptorWallets[0].externalDescriptor).toBe(PUBLIC_EXTERNAL)
    expect(payload.descriptorWallets[0].internalDescriptor).toBe(PUBLIC_INTERNAL)
    expect(toPublicDescriptor).toHaveBeenCalledWith(PUBLIC_EXTERNAL)
    expect(toPublicDescriptor).toHaveBeenCalledWith(PUBLIC_INTERNAL)
  })

  it('fails without writing its marker when a converted descriptor still holds a private key', async () => {
    const walletId = await insertSecrets(payloadWithDescriptors(PRIVATE_EXTERNAL, PRIVATE_INTERNAL))
    await recordWalletDataMigrationsApplied(walletDb, walletId, SHIPPED_MIGRATION_NAMES)
    toPublicDescriptor.mockImplementation(async (descriptor: string) => descriptor)

    await expect(runPendingWalletDataMigrations(walletDb)).rejects.toThrow(
      `Migration "${PUBLIC_PAYLOAD_DESCRIPTORS_DATA_MIGRATION_NAME}" failed`,
    )

    const payload = await loadWalletSecretsPayload(walletDb, walletId)
    expect(payload.descriptorWallets[0].externalDescriptor).toBe(PRIVATE_EXTERNAL)
    expect(await markerNames(walletId)).toEqual([...SHIPPED_MIGRATION_NAMES].sort())
  })

  it('does not record its marker when toPublicDescriptor throws', async () => {
    const walletId = await insertSecrets(payloadWithDescriptors(PRIVATE_EXTERNAL, PRIVATE_INTERNAL))
    await recordWalletDataMigrationsApplied(walletDb, walletId, SHIPPED_MIGRATION_NAMES)
    toPublicDescriptor.mockRejectedValue(new Error('descriptor conversion failed'))

    await expect(runPendingWalletDataMigrations(walletDb)).rejects.toThrow(
      `Migration "${PUBLIC_PAYLOAD_DESCRIPTORS_DATA_MIGRATION_NAME}" failed`,
    )

    const payload = await loadWalletSecretsPayload(walletDb, walletId)
    expect(payload.descriptorWallets[0].externalDescriptor).toBe(PRIVATE_EXTERNAL)
    expect(payload.descriptorWallets[0].internalDescriptor).toBe(PRIVATE_INTERNAL)
    expect(await markerNames(walletId)).toEqual([...SHIPPED_MIGRATION_NAMES].sort())
  })
})
