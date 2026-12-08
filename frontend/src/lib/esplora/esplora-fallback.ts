import { normalizeEsploraBaseUrl } from '@/lib/esplora/esplora-service-whitelist'
import {
  DEFAULT_ESPLORA_FALLBACK_URLS,
  isEsploraFallbackNetwork,
  loadEsploraFallbackPreference,
} from '@/lib/esplora/esplora-fallback-settings'
import { SyncSupersededError } from '@/lib/shared/wasm-crypto-error'
import { errorMessage } from '@/lib/shared/utils'
import { getEsploraUrl } from '@/lib/wallet/bitcoin-utils'
import { loadCustomEsploraUrl } from '@/lib/wallet/wallet-utils'
import type { NetworkMode } from '@/stores/walletStore'

function httpStatusFromError(error: unknown): number | null {
  if (typeof error !== 'object' || error == null || !('status' in error)) return null
  const status = error.status
  return typeof status === 'number' ? status : null
}

function messageSkipsEsploraFallback(message: string): boolean {
  const normalized = message.toLowerCase()
  if (normalized.includes('cancelled') || normalized.includes('canceled')) return true
  if (normalized.includes('superseded')) return true
  if (normalized.includes('bad request') || normalized.includes('not found')) return true
  return /\b(400|404)\b/.test(normalized)
}

/**
 * A failed Esplora operation may try the fallback URL once.
 * Client errors and a scan that was cancelled or superseded stay on the primary error.
 */
export function shouldRetryEsploraOperationOnFallback(error: unknown): boolean {
  if (error instanceof SyncSupersededError) return false
  const status = httpStatusFromError(error)
  if (status === 400 || status === 404) return false
  return !messageSkipsEsploraFallback(errorMessage(error))
}

function sameResolvedEsploraUrl(left: string, right: string): boolean {
  const normalizedLeft = normalizeEsploraBaseUrl(left)
  const normalizedRight = normalizeEsploraBaseUrl(right)
  if (normalizedLeft == null || normalizedRight == null) return left === right
  return normalizedLeft === normalizedRight
}

async function resolveEnabledEsploraFallbackUrl(network: NetworkMode): Promise<string | null> {
  if (!isEsploraFallbackNetwork(network)) return null
  const preference = await loadEsploraFallbackPreference(network)
  if (!preference.enabled) return null
  const configuredUrl = preference.url ?? DEFAULT_ESPLORA_FALLBACK_URLS[network]
  const resolvedUrl = getEsploraUrl(network, configuredUrl)
  return resolvedUrl.length > 0 ? resolvedUrl : null
}

/**
 * Runs `run` against the configured Esplora URL. When that throws and Use fallback
 * is saved on for mainnet, testnet, or signet, runs it once more against the fallback URL.
 */
export async function runWithOptionalEsploraFallback<T>(
  network: NetworkMode,
  run: (esploraUrl: string) => Promise<T>,
): Promise<T> {
  const primaryUrl = getEsploraUrl(network, await loadCustomEsploraUrl(network))
  try {
    return await run(primaryUrl)
  } catch (error) {
    if (!shouldRetryEsploraOperationOnFallback(error)) throw error
    const fallbackUrl = await resolveEnabledEsploraFallbackUrl(network)
    if (fallbackUrl == null || sameResolvedEsploraUrl(fallbackUrl, primaryUrl)) throw error
    return await run(fallbackUrl)
  }
}
