export const SIGNET_NETWORK_SPLIT_DATA_MIGRATION_NAME = 'signet-network-split'
export const MUTINYNET_ARKADE_OPERATOR_URL_REPAIR_DATA_MIGRATION_NAME =
  'mutinynet-arkade-operator-url-repair'
export const SIGNET_MUTINYNET_CHAIN_REPAIR_DATA_MIGRATION_NAME = 'signet-mutinynet-chain-repair'
export const PUBLIC_PAYLOAD_DESCRIPTORS_DATA_MIGRATION_NAME = 'public-payload-descriptors'

/**
 * Wallet migrations run in this order. Append a new name here and a matching
 * `migrate` function in `wallet-data-migration-registry.ts`. The main thread
 * uses this list for markers. The crypto worker runs the functions.
 */
export const WALLET_DATA_MIGRATION_ORDER = [
  SIGNET_NETWORK_SPLIT_DATA_MIGRATION_NAME,
  MUTINYNET_ARKADE_OPERATOR_URL_REPAIR_DATA_MIGRATION_NAME,
  SIGNET_MUTINYNET_CHAIN_REPAIR_DATA_MIGRATION_NAME,
  PUBLIC_PAYLOAD_DESCRIPTORS_DATA_MIGRATION_NAME,
] as const
