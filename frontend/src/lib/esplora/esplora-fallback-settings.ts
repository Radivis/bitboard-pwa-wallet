import { ensureSchemaAndDataMigrated, getDatabase } from '@/db/database'
import { normalizeEsploraBaseUrl } from '@/lib/esplora/esplora-service-whitelist'
import { DEFAULT_ESPLORA_URLS, validateEsploraUrl } from '@/lib/wallet/bitcoin-utils'
import { deleteCustomEsploraUrl, saveCustomEsploraUrl } from '@/lib/wallet/wallet-utils'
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

export type SavedEsploraEndpointData = {
  /** Null when the network default is in use and no custom row is stored. */
  primaryUrl: string | null
  /** Null when the Blockstream default is in use and no custom row is stored. */
  fallbackUrl: string | null
  useFallback: boolean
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

async function readSetting(key: string): Promise<string | null> {
  const settingsRow = await getDatabase()
    .selectFrom('settings')
    .select('value')
    .where('key', '=', key)
    .executeTakeFirst()
  const value = settingsRow?.value
  if (value == null || value.trim() === '') return null
  return value
}

async function writeSetting(key: string, value: string): Promise<void> {
  const walletDb = getDatabase()
  const existing = await walletDb
    .selectFrom('settings')
    .select('key')
    .where('key', '=', key)
    .executeTakeFirst()
  if (existing) {
    await walletDb.updateTable('settings').set({ value }).where('key', '=', key).execute()
    return
  }
  await walletDb.insertInto('settings').values({ key, value }).execute()
}

async function deleteSetting(key: string): Promise<void> {
  await getDatabase().deleteFrom('settings').where('key', '=', key).execute()
}

export async function loadEsploraFallbackPreference(
  network: NetworkMode,
): Promise<EsploraFallbackPreference> {
  if (!isEsploraFallbackNetwork(network)) return { url: null, enabled: false }
  await ensureSchemaAndDataMigrated()
  const url = await readSetting(fallbackUrlSettingsKey(network))
  const enabledValue = await readSetting(fallbackEnabledSettingsKey(network))
  return { url, enabled: enabledValue === FALLBACK_ENABLED_VALUE }
}

/**
 * Writes the primary URL, the fallback URL, and the Use fallback flag together.
 * A URL that matches its default is stored by deleting the row. The flag is
 * stored only when it is on.
 */
export async function saveEsploraEndpointData(
  input: EsploraEndpointData,
): Promise<SavedEsploraEndpointData> {
  const primaryUrl = input.primaryUrl.trim()
  validateEsploraUrl(primaryUrl, input.network)
  const fallbackNetwork = isEsploraFallbackNetwork(input.network) ? input.network : null
  const fallbackUrl = input.fallbackUrl.trim()
  if (fallbackNetwork != null) {
    if (fallbackUrl === '') throw new Error(EMPTY_ESPLORA_FALLBACK_URL_MESSAGE)
    validateEsploraUrl(fallbackUrl, input.network)
  }

  await ensureSchemaAndDataMigrated()
  const primaryIsDefault = urlsMatch(primaryUrl, DEFAULT_ESPLORA_URLS[input.network])
  if (primaryIsDefault) await deleteCustomEsploraUrl(input.network)
  else await saveCustomEsploraUrl(input.network, primaryUrl)

  if (fallbackNetwork == null) {
    return { primaryUrl: primaryIsDefault ? null : primaryUrl, fallbackUrl: null, useFallback: false }
  }

  const fallbackIsDefault = urlsMatch(fallbackUrl, DEFAULT_ESPLORA_FALLBACK_URLS[fallbackNetwork])
  const fallbackKey = fallbackUrlSettingsKey(fallbackNetwork)
  if (fallbackIsDefault) await deleteSetting(fallbackKey)
  else await writeSetting(fallbackKey, fallbackUrl)

  const enabledKey = fallbackEnabledSettingsKey(fallbackNetwork)
  if (input.useFallback) await writeSetting(enabledKey, FALLBACK_ENABLED_VALUE)
  else await deleteSetting(enabledKey)

  return {
    primaryUrl: primaryIsDefault ? null : primaryUrl,
    fallbackUrl: fallbackIsDefault ? null : fallbackUrl,
    useFallback: input.useFallback,
  }
}
