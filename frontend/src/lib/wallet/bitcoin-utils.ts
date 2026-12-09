import type { NetworkMode } from '@/stores/walletStore'
import { knownEsploraBaseServesNetwork } from '@/lib/esplora/esplora-fallback-chain'
import {
  customEsploraMatchesWhitelistedBase,
  ESPLORA_SAME_ORIGIN_PROXY_PREFIX,
  REGTEST_ESPLORA_PROXY_LOCAL_PREFIX,
  type EsploraProxyNetwork,
} from '@/lib/esplora/esplora-service-whitelist'
import type { BitcoinNetwork, TransactionDetails } from '@/workers/crypto-types'

export const DEFAULT_ESPLORA_URLS: Record<NetworkMode, string> = {
  lab: '', // In-app chain; no Esplora
  regtest: 'http://localhost:7030/api',
  /** Public Bitcoin Signet (default signet challenge). */
  signet: 'https://mempool.space/signet/api',
  /** Mutinynet — fast custom signet used for Lightning and Arkade testing. */
  mutinynet: 'https://mutinynet.com/api',
  testnet: 'https://mempool.space/testnet4/api',
  mainnet: 'https://mempool.space/api',
}

/** Max allowed difference between NWC `get_info` block height and Esplora tip before flagging. */
export const NWC_ESPLORA_BLOCK_HEIGHT_TOLERANCE = 100

/**
 * Fetches the current chain tip height from an Esplora-style HTTP API.
 * @see https://github.com/Blockstream/esplora/blob/master/API.md
 */
export async function fetchEsploraTipBlockHeight(
  esploraBaseUrl: string,
): Promise<number> {
  const base = esploraBaseUrl.replace(/\/$/, '')
  const url = `${base}/blocks/tip/height`
  const fetchResponse = await fetch(url)
  if (!fetchResponse.ok) {
    throw new Error(`Esplora tip height failed: HTTP ${fetchResponse.status}`)
  }
  const text = (await fetchResponse.text()).trim()
  const height = parseInt(text, 10)
  if (!Number.isFinite(height) || height < 0) {
    throw new Error('Esplora returned an invalid tip height')
  }
  return height
}

/**
 * Fetches the current chain tip hash from an Esplora-style HTTP API.
 * @see https://github.com/Blockstream/esplora/blob/master/API.md
 */
export async function fetchEsploraTipBlockHash(esploraBaseUrl: string): Promise<string> {
  const base = esploraBaseUrl.replace(/\/$/, '')
  const url = `${base}/blocks/tip/hash`
  const fetchResponse = await fetch(url)
  if (!fetchResponse.ok) {
    throw new Error(`Esplora tip hash failed: HTTP ${fetchResponse.status}`)
  }
  const hash = (await fetchResponse.text()).trim().toLowerCase()
  if (!/^[0-9a-f]{64}$/.test(hash)) {
    throw new Error('Esplora returned an invalid tip hash')
  }
  return hash
}

/** Height and hash of the Esplora chain tip. A reorg can keep the height and change the hash. */
export async function fetchEsploraChainTip(
  esploraBaseUrl: string,
): Promise<{ height: number; hash: string }> {
  const [height, hash] = await Promise.all([
    fetchEsploraTipBlockHeight(esploraBaseUrl),
    fetchEsploraTipBlockHash(esploraBaseUrl),
  ])
  return { height, hash }
}

function sameOriginEsploraProxyBase(
  providerId: string,
  network: EsploraProxyNetwork,
): string {
  return `${globalThis.location.origin}${ESPLORA_SAME_ORIGIN_PROXY_PREFIX}/${providerId}/${network}`
}

const NETWORK_MODE_TO_BITCOIN: Record<NetworkMode, BitcoinNetwork> = {
  lab: 'regtest',
  mainnet: 'bitcoin',
  testnet: 'testnet',
  signet: 'signet',
  mutinynet: 'mutinynet',
  regtest: 'regtest',
}

export function toBitcoinNetwork(mode: NetworkMode): BitcoinNetwork {
  return NETWORK_MODE_TO_BITCOIN[mode]
}

/** Satoshis per 1 BTC (consensus). */
export const SATS_PER_BTC = 100_000_000

/** Millisatoshis per satoshi (LN / NIP conventions). */
export const MSATS_PER_SAT = 1000

/**
 * Largest integral satoshi amount such that {@link MSATS_PER_SAT} × sats is exactly
 * representable as a JS `number` (at most `Number.MAX_SAFE_INTEGER`). NIP-47 millisat payloads
 * and some SDK APIs use IEEE doubles; multiplying above this range can silently round wrong.
 */
export const MAX_SATS_MSAT_AMOUNT_NUMBER = Math.floor(
  Number.MAX_SAFE_INTEGER / MSATS_PER_SAT,
)

/**
 * Converts satoshis to millisatoshis as a numeric NIP-47/SDK `amount`, only when the product is exact in JS.
 * @throws RangeError when `sats` is not an integer or outside `[0, MAX_SATS_MSAT_AMOUNT_NUMBER]`.
 */
export function msatsAmountNumberFromSatsExact(sats: number): number {
  if (!Number.isInteger(sats)) {
    throw new RangeError('sats must be an integer')
  }
  if (sats < 0 || sats > MAX_SATS_MSAT_AMOUNT_NUMBER) {
    throw new RangeError(
      `sats out of safe millisatoshi conversion range (0-${MAX_SATS_MSAT_AMOUNT_NUMBER})`,
    )
  }
  return sats * MSATS_PER_SAT
}

/** Upper bound for sat amounts passed through JS (safe integer range). */
export const MAX_SAFE_SATS = Number.MAX_SAFE_INTEGER

export function formatBTC(sats: number): string {
  return (sats / SATS_PER_BTC).toFixed(8)
}

/**
 * Formats a satoshi amount as a base-10 integer string: plain digits, no thousands
 * grouping and no fraction part. Sats are indivisible on-chain; any float is floored
 * (sub-sat or Lightning-fractional display is out of scope until needed).
 */
export function formatSats(sats: number): string {
  if (!Number.isFinite(sats) || sats < 0) {
    return '0'
  }
  return String(Math.floor(Math.min(sats, MAX_SAFE_SATS)))
}

const MAX_SAFE_SATS_DIGITS = String(MAX_SAFE_SATS)

/**
 * Satoshis from a non-negative decimal string. Digits past `fractionDigits` are dropped.
 * `parseFloat` then `Math.floor` turns some exact amounts one sat too low
 * (`0.00493086` BTC is 493086 sats, and the float product is just under that).
 * Returns null when the text is not a plain decimal. Values above the safe integer range clamp.
 */
export function satsFromNonNegativeDecimalAmount(
  amount: string,
  fractionDigits: number,
): number | null {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(amount)
  if (match == null) return null
  const whole = match[1] ?? '0'
  const fraction = (match[2] ?? '').slice(0, fractionDigits).padEnd(fractionDigits, '0')
  const digits = `${whole}${fraction}`.replace(/^0+/, '') || '0'
  if (
    digits.length > MAX_SAFE_SATS_DIGITS.length ||
    (digits.length === MAX_SAFE_SATS_DIGITS.length && digits > MAX_SAFE_SATS_DIGITS)
  ) {
    return MAX_SAFE_SATS
  }
  return Number(digits)
}

/**
 * Parses a BTC amount string to satoshis. Returns 0 for invalid or negative
 * input; clamps to MAX_SAFE_INTEGER to avoid overflow.
 */
export function parseBTC(btcString: string): number {
  if (typeof btcString !== 'string' || btcString.trim() === '') {
    return 0
  }
  const trimmed = btcString.trim()
  if (trimmed.startsWith('-')) return 0
  const sats = satsFromNonNegativeDecimalAmount(trimmed, 8)
  return sats ?? 0
}

export { isValidAddress } from '@/lib/wallet/bitcoin-address'

/**
 * Validates an Esplora endpoint URL.
 * - Must be a valid URL
 * - Non-regtest networks require HTTPS
 *
 * @throws {Error} If the URL is invalid
 */
export function validateEsploraUrl(url: string, networkMode: NetworkMode): void {
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('URL must use http or https')
    }
    if (networkMode !== 'regtest' && networkMode !== 'lab' && parsed.protocol !== 'https:') {
      throw new Error(
        `${networkMode} requires HTTPS. Use https:// for your Esplora endpoint.`,
      )
    }
  } catch (err) {
    if (err instanceof TypeError) {
      throw new Error('Invalid URL', { cause: err })
    }
    throw err
  }
}

export function getEsploraUrl(
  network: NetworkMode,
  customUrl?: string | null,
): string {
  if (network === 'lab') {
    return '' // In-app chain; no Esplora
  }
  if (network === 'regtest') {
    if (customUrl && knownEsploraBaseServesNetwork(customUrl, network)) {
      return customUrl
    }
    // Direct localhost:7030 from a 127.0.0.1 E2E origin fails Chromium worker fetch
    // (`net::ERR_FAILED` on `/address/.../utxo`), which aborts Arkade session hydrate.
    // Same-origin Vite proxy — same pattern as the Arkade operator.
    if (typeof globalThis.location !== 'undefined') {
      return `${globalThis.location.origin}${REGTEST_ESPLORA_PROXY_LOCAL_PREFIX}`
    }
    return DEFAULT_ESPLORA_URLS.regtest
  }
  if (
    network === 'mainnet' ||
    network === 'testnet' ||
    network === 'signet' ||
    network === 'mutinynet'
  ) {
    if (customUrl && knownEsploraBaseServesNetwork(customUrl, network)) {
      const match = customEsploraMatchesWhitelistedBase(customUrl, network)
      if (match) {
        return sameOriginEsploraProxyBase(match.providerId, network)
      }
      return customUrl
    }
    return sameOriginEsploraProxyBase('default', network)
  }
  return DEFAULT_ESPLORA_URLS[network]
}

export function truncateAddress(
  address: string,
  prefixLen = 8,
  suffixLen = 8,
): string {
  if (address.length <= prefixLen + suffixLen) return address
  return `${address.slice(0, prefixLen)}...${address.slice(-suffixLen)}`
}

/**
 * Confirmations for a dashboard row. Pending is 0. A confirmed row stays
 * unknown until the local tip is at least its block height.
 */
export function onchainConfirmationCount(
  transaction: Pick<TransactionDetails, 'isConfirmed' | 'confirmationBlockHeight'>,
  localTipHeight: number | null,
): number | null {
  if (!transaction.isConfirmed || transaction.confirmationBlockHeight == null) {
    return 0
  }
  if (localTipHeight == null || localTipHeight < transaction.confirmationBlockHeight) {
    return null
  }
  return localTipHeight - transaction.confirmationBlockHeight + 1
}

export function formatTxDirection(tx: TransactionDetails): 'sent' | 'received' {
  return tx.sentSats > tx.receivedSats ? 'sent' : 'received'
}

/** Total wallet outflow for a sent tx (payment + fee), i.e. inputs minus change credited back. */
export function getTxGrossWalletDebitSats(tx: TransactionDetails): number {
  return tx.sentSats - tx.receivedSats
}

/**
 * Amount shown in the transaction list: net to recipients for sent (excl. fee when known),
 * net received for incoming.
 *
 * Esplora/BDK: gross wallet debit includes fee; subtract `feeSats` when known.
 * Lab (`isLabTx`): `sentSats` is already payment-only — do not subtract fee again.
 */
export function getTxListDisplayAmountSats(tx: TransactionDetails): number {
  if (formatTxDirection(tx) === 'received') {
    return tx.receivedSats - tx.sentSats
  }
  const grossWalletDebit = getTxGrossWalletDebitSats(tx)
  const feeSats = tx.feeSats
  if (!tx.isLabTx && feeSats != null) {
    return grossWalletDebit - feeSats
  }
  return grossWalletDebit
}

/** @deprecated Prefer {@link getTxListDisplayAmountSats} for list UI. */
export function getTxAmount(tx: TransactionDetails): number {
  return getTxListDisplayAmountSats(tx)
}
