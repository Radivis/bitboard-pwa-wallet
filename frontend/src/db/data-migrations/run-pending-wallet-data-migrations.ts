import type { Kysely } from 'kysely'
import { ensureSchemaAndDataMigrated, getDatabase } from '@/db/database'
import { withMigrationRetriesAndFailureReport } from '@/db/migrations/wallet-migration-failure-report'
import type { Database } from '@/db/schema'
import {
  listWalletIdsWithSecrets,
  updateWalletSecretsEncryptedPayloadWithRetry,
} from '@/db/wallet-persistence'
import {
  parseHistoricalSignetOnchainChain,
  type HistoricalSignetOnchainChain,
} from '@/lib/wallet/historical-signet-onchain-chain'
import { useCryptoStore } from '@/stores/cryptoStore'
import { waitForCryptoWorkerHealthy } from '@/workers/crypto-factory'
import { ensureSecretsChannel } from '@/workers/secrets-channel'
import {
  SIGNET_NETWORK_SPLIT_DATA_MIGRATION_NAME,
  WALLET_DATA_MIGRATION_ORDER,
} from './data-migration-names'
import {
  readDeviceDataMigrationResult,
  runDeviceDataMigrations,
} from './device-data-migrations'
import {
  listAppliedWalletDataMigrationNames,
  recordWalletDataMigrationsApplied,
} from './wallet-data-migration-markers'

/**
 * Brings every wallet's encrypted payload up to date. Needs an active wallet
 * secrets session and a crypto worker that can decrypt over the secrets channel.
 * Must finish before any rail reads a payload, because an unmigrated payload's
 * `signet` rows would be read as public Signet.
 */
export async function runPendingWalletDataMigrations(walletDb: Kysely<Database>): Promise<void> {
  await withMigrationRetriesAndFailureReport(() => runPendingWalletDataMigrationsOnce(walletDb))
}

async function runPendingWalletDataMigrationsOnce(walletDb: Kysely<Database>): Promise<void> {
  await runDeviceDataMigrations(walletDb)
  const historicalSignetOnchainChain = await readHistoricalSignetOnchainChain(walletDb)
  for (const walletId of await listWalletIdsWithSecrets(walletDb)) {
    await migrateWalletIfPending(walletDb, walletId, historicalSignetOnchainChain)
  }
}

export async function runPendingWalletDataMigrationsForUnlock(): Promise<void> {
  await ensureSchemaAndDataMigrated()
  await waitForCryptoWorkerHealthy()
  await ensureSecretsChannel()
  await runPendingWalletDataMigrations(getDatabase())
}

async function readHistoricalSignetOnchainChain(
  walletDb: Kysely<Database>,
): Promise<HistoricalSignetOnchainChain> {
  const historicalSignetOnchainChain = parseHistoricalSignetOnchainChain(
    await readDeviceDataMigrationResult(walletDb, SIGNET_NETWORK_SPLIT_DATA_MIGRATION_NAME),
  )
  if (historicalSignetOnchainChain == null) {
    throw new Error('Signet network split device migration has no valid result')
  }
  return historicalSignetOnchainChain
}

async function listPendingWalletDataMigrationNames(
  walletDb: Kysely<Database>,
  walletId: number,
): Promise<string[]> {
  const appliedNames = await listAppliedWalletDataMigrationNames(walletDb, walletId)
  return WALLET_DATA_MIGRATION_ORDER.filter((migrationName) => !appliedNames.has(migrationName))
}

/**
 * Pending names are re-read inside the CAS transform, which runs under the
 * wallet writer lock, so a concurrent runner cannot apply the same migration twice.
 * The crypto worker re-encrypts even when no row changed, so `updated_at` does not
 * reveal whether the wallet held affected data.
 */
async function migrateWalletIfPending(
  walletDb: Kysely<Database>,
  walletId: number,
  historicalSignetOnchainChain: HistoricalSignetOnchainChain,
): Promise<void> {
  const pendingBeforeLock = await listPendingWalletDataMigrationNames(walletDb, walletId)
  if (pendingBeforeLock.length === 0) return

  let appliedMigrationNames: string[] = []
  const { migrateWalletSecretsPayload } = useCryptoStore.getState()
  await updateWalletSecretsEncryptedPayloadWithRetry({
    walletDb,
    walletId,
    transform: async (encryptedPayload) => {
      const pendingMigrationNames = await listPendingWalletDataMigrationNames(walletDb, walletId)
      appliedMigrationNames = pendingMigrationNames
      return migrateWalletSecretsPayload({
        encryptedPayload,
        historicalSignetOnchainChain,
        pendingMigrationNames,
      })
    },
    writeAlongsideInTransaction: (transaction) =>
      recordWalletDataMigrationsApplied(transaction, walletId, appliedMigrationNames),
  })
}
