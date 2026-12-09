import { ensureSchemaAndDataMigrated, getDatabase } from '@/db/database'
import { deleteSetting, readSetting, writeSetting } from '@/db/settings-rows'
import { normalizeEsploraBaseUrl } from '@/lib/esplora/esplora-service-whitelist'
import { DEFAULT_ESPLORA_URLS, validateEsploraUrl } from '@/lib/wallet/bitcoin-utils'
import {
  EsploraEndpointChainRejection,
  esploraUrlServesTestnet3,
  inspectEsploraFallbackChain,
  isEsploraEndpointChainNetwork,
} from '@/lib/esplora/esplora-fallback-chain'
import { CUSTOM_ESPLORA_URL_KEY_PREFIX } from '@/lib/wallet/historical-signet-onchain-chain'
import type { NetworkMode } from '@/stores/walletStore'

/** Networks that can retry a failed Esplora operation against a second URL. */
export const ESPLORA_FALLBACK_NETWORKS = ['mainnet', 'testnet', 'signet'] as const

export type EsploraFallbackNetwork = (typeof ESPLORA_FALLBACK_NETWORKS)[number]

/**
 * Blockstream bases for the three public networks. Testnet is testnet4.
 * Stored only when the user saves a different URL.
 */
export const DEFAULT_ESPLORA_FALLBACK_URLS: Record<EsploraFallbackNetwork, string> = {
  mainnet: 'https://blockstream.info/api',
  testnet: 'https://blockstream.info/testnet4/api',
  signet: 'https://blockstream.info/signet/api',
}

const ESPLORA_FALLBACK_ENABLED_KEY_PREFIX = 'esplora_fallback_enabled_'
const ESPLORA_FALLBACK_URL_KEY_PREFIX = 'esplora_fallback_url_'
const FALLBACK_ENABLED_VALUE = '1'

/** Shown when a fallback network is saved with a blank fallback field. */
export const EMPTY_ESPLORA_FALLBACK_URL_MESSAGE =
  'The fallback endpoint is empty. Reset it to the default, or enter a valid URL.'

export type EsploraFallbackPreference = {
  /** Null when the Blockstream default for that network should be shown. */
  url: string | null
  enabled: boolean
}

export type EsploraEndpointData = {
  network: NetworkMode
  primaryUrl: string
  fallbackUrl: string
  useFallback: boolean
}

export type SaveEsploraEndpointOptions = {
  /**
   * Called after the chain probe and before any settings write.
   * Throw to cancel the save, for example when the selected network changed.
   */
  confirmSelectedNetworkUnchanged?: () => void
}

export type SavedEsploraEndpointData = {
  /** Null when the network default is in use and no custom row is stored. */
  primaryUrl: string | null
  /** Null when the Blockstream default is in use and no custom row is stored. */
  fallbackUrl: string | null
  useFallback: boolean
  /** Set when an unknown fallback URL was saved because its chain could not be verified. */
  fallbackChainWarning: string | null
  /** Set when an unknown primary URL was saved because its chain could not be verified. */
  primaryChainWarning: string | null
}

export function isEsploraFallbackNetwork(
  network: NetworkMode,
): network is EsploraFallbackNetwork {
  return (ESPLORA_FALLBACK_NETWORKS as readonly NetworkMode[]).includes(network)
}

function fallbackEnabledSettingsKey(network: EsploraFallbackNetwork): string {
  return `${ESPLORA_FALLBACK_ENABLED_KEY_PREFIX}${network}`
}

function fallbackUrlSettingsKey(network: EsploraFallbackNetwork): string {
  return `${ESPLORA_FALLBACK_URL_KEY_PREFIX}${network}`
}

function urlsMatch(left: string, right: string): boolean {
  const normalizedLeft = normalizeEsploraBaseUrl(left)
  const normalizedRight = normalizeEsploraBaseUrl(right)
  if (normalizedLeft == null || normalizedRight == null) return left.trim() === right.trim()
  return normalizedLeft === normalizedRight
}

function storedSettingValue(value: string | null): string | null {
  if (value == null || value.trim() === '') return null
  return value
}

/**
 * A saved testnet3 endpoint is removed on read. That includes the two public
 * bases and any other URL whose genesis hash is testnet3. Settings then shows
 * the network default, and an enabled fallback can retry the Blockstream default.
 */
export async function readSettingForgettingTestnet3Base(
  walletDb: Parameters<typeof readSetting>[0],
  settingsKey: string,
): Promise<string | null> {
  const storedValue = await readSetting(walletDb, settingsKey)
  if (storedValue == null || !(await esploraUrlServesTestnet3(storedValue))) return storedValue
  await deleteSetting(walletDb, settingsKey)
  return null
}

export async function loadEsploraFallbackPreference(
  network: NetworkMode,
): Promise<EsploraFallbackPreference> {
  if (!isEsploraFallbackNetwork(network)) return { url: null, enabled: false }
  await ensureSchemaAndDataMigrated()
  const walletDb = getDatabase()
  const url = storedSettingValue(
    await readSettingForgettingTestnet3Base(walletDb, fallbackUrlSettingsKey(network)),
  )
  const enabledValue = await readSetting(walletDb, fallbackEnabledSettingsKey(network))
  return { url, enabled: enabledValue === FALLBACK_ENABLED_VALUE }
}

/**
 * Writes the primary URL, the fallback URL, and the Use fallback flag in one
 * transaction. A URL that matches its default is stored by deleting the row.
 * The flag is stored only when it is on. A failed statement rolls the whole
 * write back.
 */
export async function saveEsploraEndpointData(
  input: EsploraEndpointData,
  options?: SaveEsploraEndpointOptions,
): Promise<SavedEsploraEndpointData> {
  const primaryUrl = input.primaryUrl.trim()
  validateEsploraUrl(primaryUrl, input.network)
  const fallbackNetwork = isEsploraFallbackNetwork(input.network) ? input.network : null
  const fallbackUrl = input.fallbackUrl.trim()
  const primaryChainWarning = await endpointChainWarning(primaryUrl, input.network, 'primary')
  const savedFallbackChainWarning = await fallbackChainWarning(
    fallbackNetwork,
    fallbackUrl,
    input.network,
  )

  await ensureSchemaAndDataMigrated()
  const primaryIsDefault = urlsMatch(primaryUrl, DEFAULT_ESPLORA_URLS[input.network])
  const walletDb = getDatabase()
  return walletDb.transaction().execute(async (transaction) => {
    options?.confirmSelectedNetworkUnchanged?.()
    const primaryKey = `${CUSTOM_ESPLORA_URL_KEY_PREFIX}${input.network}`
    if (primaryIsDefault) await deleteSetting(transaction, primaryKey)
    else await writeSetting(transaction, primaryKey, primaryUrl)

    if (fallbackNetwork == null) {
      return {
        primaryUrl: primaryIsDefault ? null : primaryUrl,
        fallbackUrl: null,
        useFallback: false,
        fallbackChainWarning: null,
        primaryChainWarning,
      }
    }

    const fallbackIsDefault = urlsMatch(fallbackUrl, DEFAULT_ESPLORA_FALLBACK_URLS[fallbackNetwork])
    const fallbackKey = fallbackUrlSettingsKey(fallbackNetwork)
    if (fallbackIsDefault) await deleteSetting(transaction, fallbackKey)
    else await writeSetting(transaction, fallbackKey, fallbackUrl)

    const enabledKey = fallbackEnabledSettingsKey(fallbackNetwork)
    if (input.useFallback) await writeSetting(transaction, enabledKey, FALLBACK_ENABLED_VALUE)
    else await deleteSetting(transaction, enabledKey)

    return {
      primaryUrl: primaryIsDefault ? null : primaryUrl,
      fallbackUrl: fallbackIsDefault ? null : fallbackUrl,
      useFallback: input.useFallback,
      fallbackChainWarning: savedFallbackChainWarning,
      primaryChainWarning,
    }
  })
}

/**
 * A known base on the wrong chain throws before any settings write.
 * An unknown URL is probed. A probe that cannot reach the server still saves.
 */
async function endpointChainWarning(
  url: string,
  network: NetworkMode,
  endpointField: 'primary' | 'fallback',
): Promise<string | null> {
  if (!isEsploraEndpointChainNetwork(network)) return null
  const inspection = await inspectEsploraFallbackChain(url, network)
  if (inspection.action === 'reject') {
    throw new EsploraEndpointChainRejection(endpointField, inspection.message)
  }
  if (inspection.action === 'save-with-warning') return inspection.message
  return null
}

async function fallbackChainWarning(
  fallbackNetwork: EsploraFallbackNetwork | null,
  fallbackUrl: string,
  network: NetworkMode,
): Promise<string | null> {
  if (fallbackNetwork == null) return null
  if (fallbackUrl === '') throw new Error(EMPTY_ESPLORA_FALLBACK_URL_MESSAGE)
  validateEsploraUrl(fallbackUrl, network)
  return endpointChainWarning(fallbackUrl, network, 'fallback')
}
