import {
  WALLET_DATA_MIGRATIONS,
  type WalletDataMigration,
  type WalletDataMigrationContext,
} from '@/db/data-migrations/wallet-data-migration-registry'
import type { EncryptedBlob } from '@/lib/shared/encrypted-blob-types'
import { parseWalletPayloadJson, type WalletSecretsPayload } from '@/lib/wallet/wallet-domain-types'
import type { MigrateWalletSecretsPayloadParams } from '@/workers/crypto-api'

export type WalletDataMigrationPayloadDeps = {
  decrypt: (encrypted: EncryptedBlob) => Promise<string>
  encrypt: (plaintext: string) => Promise<EncryptedBlob>
  toPublicDescriptor: (descriptor: string) => Promise<string>
}

/**
 * Decrypts a payload, runs the named migrations in registry order, and returns
 * the next ciphertext. Always re-encrypts, including when the JSON is unchanged
 * and when `pendingMigrationNames` is empty.
 */
export async function applyPendingWalletDataMigrationsEncrypted(
  deps: WalletDataMigrationPayloadDeps,
  params: MigrateWalletSecretsPayloadParams,
): Promise<EncryptedBlob> {
  const pendingMigrations = pendingMigrationsInRegistryOrder(params.pendingMigrationNames)
  const plaintext = await deps.decrypt(params.encryptedPayload)
  const payload = parseWalletPayloadJson(plaintext)
  const migratedPayload = await applyWalletDataMigrations(payload, pendingMigrations, {
    historicalSignetOnchainChain: params.historicalSignetOnchainChain,
    toPublicDescriptor: deps.toPublicDescriptor,
  })
  return deps.encrypt(JSON.stringify(migratedPayload))
}

function pendingMigrationsInRegistryOrder(
  pendingMigrationNames: readonly string[],
): WalletDataMigration[] {
  const pendingNames = new Set(pendingMigrationNames)
  const knownNames = new Set(WALLET_DATA_MIGRATIONS.map((migration) => migration.name))
  for (const pendingName of pendingNames) {
    if (!knownNames.has(pendingName)) {
      throw new Error(`Unknown wallet data migration "${pendingName}"`)
    }
  }
  return WALLET_DATA_MIGRATIONS.filter((migration) => pendingNames.has(migration.name))
}

async function applyWalletDataMigrations(
  payload: WalletSecretsPayload,
  migrations: readonly WalletDataMigration[],
  context: WalletDataMigrationContext,
): Promise<WalletSecretsPayload> {
  let migratedPayload = payload
  for (const migration of migrations) {
    migratedPayload = await applyOneWalletDataMigration(migratedPayload, migration, context)
  }
  return migratedPayload
}

async function applyOneWalletDataMigration(
  payload: WalletSecretsPayload,
  migration: WalletDataMigration,
  context: WalletDataMigrationContext,
): Promise<WalletSecretsPayload> {
  try {
    return await migration.migrate(payload, context)
  } catch (migrationError) {
    throw walletDataMigrationFailedError(migration.name, migrationError)
  }
}

/**
 * The reason is part of `message` because this error crosses Comlink, which
 * keeps the message and can drop `cause`. The name prefix stays so the OPFS
 * failure report can still parse it.
 */
function walletDataMigrationFailedError(migrationName: string, migrationError: unknown): Error {
  const detail = migrationError instanceof Error ? migrationError.message : String(migrationError)
  const message =
    detail.length > 0
      ? `Migration "${migrationName}" failed: ${detail}`
      : `Migration "${migrationName}" failed`
  return new Error(message, { cause: migrationError })
}
