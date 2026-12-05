import type { HistoricalSignetOnchainChain } from '@/lib/wallet/historical-signet-onchain-chain'
import { publicizePayloadDescriptors } from '@/lib/wallet/public-payload-descriptors-migration'
import {
  applySignetNetworkSplitToPayload,
  dropDescriptorWalletsContradictingTheirNetwork,
  repairMutinynetArkadeOperatorUrl,
} from '@/lib/wallet/signet-network-split-migration'
import type { WalletSecretsPayload } from '@/lib/wallet/wallet-domain-types'
import {
  MUTINYNET_ARKADE_OPERATOR_URL_REPAIR_DATA_MIGRATION_NAME,
  PUBLIC_PAYLOAD_DESCRIPTORS_DATA_MIGRATION_NAME,
  SIGNET_MUTINYNET_CHAIN_REPAIR_DATA_MIGRATION_NAME,
  SIGNET_NETWORK_SPLIT_DATA_MIGRATION_NAME,
  WALLET_DATA_MIGRATION_ORDER,
} from './data-migration-names'

/** Device-level facts and services that wallet migrations may depend on. */
export interface WalletDataMigrationContext {
  historicalSignetOnchainChain: HistoricalSignetOnchainChain
  /** Crypto worker WASM conversion. Injected so this registry does not import the worker. */
  toPublicDescriptor: (descriptor: string) => Promise<string>
}

export interface WalletDataMigration {
  name: string
  migrate: (
    payload: WalletSecretsPayload,
    context: WalletDataMigrationContext,
  ) => WalletSecretsPayload | Promise<WalletSecretsPayload>
}

/**
 * Applied in `WALLET_DATA_MIGRATION_ORDER`. Append a new name there and a
 * `migrate` function here. Only the crypto worker imports this registry.
 */
const migrateByName: Record<
  (typeof WALLET_DATA_MIGRATION_ORDER)[number],
  WalletDataMigration['migrate']
> = {
  [SIGNET_NETWORK_SPLIT_DATA_MIGRATION_NAME]: (payload, context) =>
    applySignetNetworkSplitToPayload(payload, context.historicalSignetOnchainChain),
  [MUTINYNET_ARKADE_OPERATOR_URL_REPAIR_DATA_MIGRATION_NAME]: (payload) =>
    repairMutinynetArkadeOperatorUrl(payload),
  [SIGNET_MUTINYNET_CHAIN_REPAIR_DATA_MIGRATION_NAME]: (payload) =>
    dropDescriptorWalletsContradictingTheirNetwork(payload),
  [PUBLIC_PAYLOAD_DESCRIPTORS_DATA_MIGRATION_NAME]: (payload, context) =>
    publicizePayloadDescriptors(payload, context.toPublicDescriptor),
}

export const WALLET_DATA_MIGRATIONS: readonly WalletDataMigration[] = WALLET_DATA_MIGRATION_ORDER.map(
  (name) => ({
    name,
    migrate: migrateByName[name],
  }),
)
