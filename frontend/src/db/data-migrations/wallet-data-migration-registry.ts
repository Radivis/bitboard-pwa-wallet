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
} from './data-migration-names'

/** Device-level facts and services that wallet migrations may depend on. */
export interface WalletDataMigrationContext {
  historicalSignetOnchainChain: HistoricalSignetOnchainChain
  /** Crypto worker conversion. Injected so this registry does not import the store graph. */
  toPublicDescriptor: (descriptor: string) => Promise<string>
}

export interface WalletDataMigration {
  name: string
  migrate: (
    payload: WalletSecretsPayload,
    context: WalletDataMigrationContext,
  ) => WalletSecretsPayload | Promise<WalletSecretsPayload>
}

/** Applied in this order. Append new migrations at the end. */
export const WALLET_DATA_MIGRATIONS: readonly WalletDataMigration[] = [
  {
    name: SIGNET_NETWORK_SPLIT_DATA_MIGRATION_NAME,
    migrate: (payload, context) =>
      applySignetNetworkSplitToPayload(payload, context.historicalSignetOnchainChain),
  },
  {
    name: MUTINYNET_ARKADE_OPERATOR_URL_REPAIR_DATA_MIGRATION_NAME,
    migrate: (payload) => repairMutinynetArkadeOperatorUrl(payload),
  },
  {
    name: SIGNET_MUTINYNET_CHAIN_REPAIR_DATA_MIGRATION_NAME,
    migrate: (payload) => dropDescriptorWalletsContradictingTheirNetwork(payload),
  },
  {
    name: PUBLIC_PAYLOAD_DESCRIPTORS_DATA_MIGRATION_NAME,
    migrate: (payload, context) =>
      publicizePayloadDescriptors(payload, context.toPublicDescriptor),
  },
]
