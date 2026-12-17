import {
  ESPLORA_PROVIDER_BASES,
  ESPLORA_PROVIDER_IDS,
  normalizeEsploraBaseUrl,
  type EsploraProxyNetwork,
} from '@/lib/esplora/esplora-service-whitelist'
import { SIGNET_MUTINYNET_HEIGHT_BOUNDARY } from '@/lib/wallet/signet-mutinynet-chain-classifier'
import type { NetworkMode } from '@/stores/walletStore'

/** Chains a public Esplora base or a genesis hash can be pinned to. */
export type KnownEsploraChain = 'mainnet' | 'testnet4' | 'testnet3' | 'signet' | 'mutinynet'

export type EsploraFallbackChainNetwork = 'mainnet' | 'testnet' | 'signet'

/** Networks whose Esplora URL can be pinned to a known chain. */
export type EsploraEndpointChainNetwork = EsploraFallbackChainNetwork | 'mutinynet'

/**
 * Public testnet3 bases. They are not proxied. Settings and URL resolution
 * recognize them so a saved testnet3 URL is rejected instead of contacted.
 */
const TESTNET3_ESPLORA_BASES = [
  'https://blockstream.info/testnet/api',
  'https://mempool.space/testnet/api',
] as const

/**
 * Display-hex genesis hashes. Mainnet, testnet4, and signet match
 * `E2E_ARKADE_MOCK_ESPLORA_GENESIS_BY_NETWORK`. Testnet3 is Bitcoin testnet3 block 0.
 * Signet and Mutinynet share the signet genesis.
 */
export const ESPLORA_GENESIS_HASH: Record<
  'mainnet' | 'testnet4' | 'testnet3' | 'signet',
  string
> = {
  mainnet: '000000000019d6689c085ae165831e934ff763ae46a2a6c172b3f1b60a8ce26f',
  testnet4: '00000000da84f2bafbbc53dee25a72ae507ff4914b867c565be350b0da8bf043',
  testnet3: '000000000933ea01ad0ee984209779baaec3ced90fa3f408719526f8d77f4943',
  signet: '00000008819873e925422c1ff0f99f7cc9bbb232af63a077a480a3633bee1ef6',
}

const CHAIN_LABEL: Record<KnownEsploraChain, string> = {
  mainnet: 'mainnet',
  testnet4: 'testnet4',
  testnet3: 'testnet3',
  signet: 'Signet',
  mutinynet: 'Mutinynet',
}

const ESPLORA_CHAIN_PROBE_TIMEOUT_MS = 8_000

const UNVERIFIED_CHAIN_MESSAGE =
  'Could not verify which chain this endpoint serves. It was saved anyway.'

const SIGNET_FAMILY_TIP_UNKNOWN_MESSAGE =
  'Could not tell Signet from Mutinynet because the tip is still the genesis block. It was saved anyway.'

const SIGNET_FAMILY_TIP_UNREADABLE_MESSAGE =
  'Could not tell Signet from Mutinynet because the tip height could not be read. It was saved anyway.'

export type EsploraFallbackChainInspection =
  | { action: 'save' }
  | { action: 'save-with-warning'; message: string }
  | { action: 'reject'; message: string }

const KNOWN_CHAIN_BY_NORMALIZED_BASE = knownChainByNormalizedBase()

function knownChainByNormalizedBase(): Map<string, KnownEsploraChain> {
  const chains = new Map<string, KnownEsploraChain>()
  for (const providerId of ESPLORA_PROVIDER_IDS) {
    const bases = ESPLORA_PROVIDER_BASES[providerId]
    for (const network of Object.keys(bases) as EsploraProxyNetwork[]) {
      const baseUrl = bases[network]
      if (baseUrl == null) continue
      const normalized = normalizeEsploraBaseUrl(baseUrl)
      if (normalized == null) continue
      chains.set(normalized, chainForAllowlistedBase(network))
    }
  }
  for (const testnet3Base of TESTNET3_ESPLORA_BASES) {
    const normalized = normalizeEsploraBaseUrl(testnet3Base)
    if (normalized != null) chains.set(normalized, 'testnet3')
  }
  return chains
}

/** The app's `testnet` network is testnet4. */
function chainForAllowlistedBase(network: EsploraProxyNetwork): KnownEsploraChain {
  if (network === 'testnet') return 'testnet4'
  return network
}

export function isEsploraEndpointChainNetwork(
  network: NetworkMode,
): network is EsploraEndpointChainNetwork {
  return (
    network === 'mainnet' ||
    network === 'testnet' ||
    network === 'signet' ||
    network === 'mutinynet'
  )
}

function expectedChain(network: EsploraEndpointChainNetwork): KnownEsploraChain {
  if (network === 'testnet') return 'testnet4'
  return network
}

export function knownEsploraChainForBaseUrl(url: string): KnownEsploraChain | null {
  const normalized = normalizeEsploraBaseUrl(url)
  if (normalized == null) return null
  return KNOWN_CHAIN_BY_NORMALIZED_BASE.get(normalized) ?? null
}

/** Public testnet3 bases are not contacted. */
export function isKnownTestnet3EsploraBase(url: string): boolean {
  return knownEsploraChainForBaseUrl(url) === 'testnet3'
}

/**
 * Unknown bases are asked for their genesis once per page load.
 * A failed request is remembered too, so sync does not wait on this check again
 * until the page is reloaded.
 */
const normalizedEsploraBasesAlreadyCheckedForTestnet3 = new Set<string>()

/** True when the URL is a public testnet3 base or its genesis hash is testnet3. */
export async function esploraUrlServesTestnet3(url: string): Promise<boolean> {
  const knownChain = knownEsploraChainForBaseUrl(url)
  if (knownChain === 'testnet3') return true
  if (knownChain != null) return false
  const normalized = normalizeEsploraBaseUrl(url)
  if (normalized == null) return false
  if (normalizedEsploraBasesAlreadyCheckedForTestnet3.has(normalized)) return false
  const servesTestnet3 = await unknownBaseServesTestnet3(normalized)
  if (!servesTestnet3) normalizedEsploraBasesAlreadyCheckedForTestnet3.add(normalized)
  return servesTestnet3
}

async function unknownBaseServesTestnet3(normalizedBase: string): Promise<boolean> {
  try {
    const genesisHash = (await readEsploraText(`${normalizedBase}/block-height/0`)).toLowerCase()
    return genesisHash === ESPLORA_GENESIS_HASH.testnet3
  } catch {
    return false
  }
}

/** Message when a known public base is a different chain than the fallback network. */
export function knownFallbackChainMismatch(
  url: string,
  network: EsploraEndpointChainNetwork,
): string | null {
  const known = knownEsploraChainForBaseUrl(url)
  if (known == null) return null
  const expected = expectedChain(network)
  if (known === expected) return null
  return chainMismatchMessage(CHAIN_LABEL[known], expected)
}

/** Thrown before a settings write when a primary or fallback URL is the wrong chain. */
export class EsploraEndpointChainRejection extends Error {
  readonly endpointField: 'primary' | 'fallback'

  constructor(endpointField: 'primary' | 'fallback', message: string) {
    super(message)
    this.name = 'EsploraEndpointChainRejection'
    this.endpointField = endpointField
  }
}

/**
 * Known bases are compared locally. An unknown URL is asked for its genesis hash,
 * then the Signet/Mutinynet tip boundary when that genesis is the signet genesis.
 * A probe that cannot reach the server does not block the save.
 * A signet genesis whose tip height cannot be read is rejected on mainnet and testnet.
 */
export async function inspectEsploraFallbackChain(
  url: string,
  network: EsploraEndpointChainNetwork,
): Promise<EsploraFallbackChainInspection> {
  const knownMismatch = knownFallbackChainMismatch(url, network)
  if (knownMismatch != null) return { action: 'reject', message: knownMismatch }
  if (knownEsploraChainForBaseUrl(url) != null) return { action: 'save' }

  const probed = await probeUnknownEsploraChain(url)
  if (probed.status === 'unreachable') {
    return { action: 'save-with-warning', message: UNVERIFIED_CHAIN_MESSAGE }
  }
  if (probed.status === 'signet-family-unknown-tip') {
    return signetFamilyInspection(network, SIGNET_FAMILY_TIP_UNKNOWN_MESSAGE)
  }
  if (probed.status === 'signet-family-tip-unreadable') {
    return signetFamilyInspection(network, SIGNET_FAMILY_TIP_UNREADABLE_MESSAGE)
  }
  if (probed.status === 'different-chain') {
    return {
      action: 'reject',
      message: `This endpoint serves a different chain. This network is ${CHAIN_LABEL[expectedChain(network)]}.`,
    }
  }
  const expected = expectedChain(network)
  if (probed.chain === expected) return { action: 'save' }
  return { action: 'reject', message: chainMismatchMessage(CHAIN_LABEL[probed.chain], expected) }
}

type ProbedEsploraChain =
  | { status: 'chain'; chain: KnownEsploraChain }
  | { status: 'signet-family-unknown-tip' }
  | { status: 'signet-family-tip-unreadable' }
  | { status: 'different-chain' }
  | { status: 'unreachable' }

/** Signet and Mutinynet share a genesis. Other networks can reject that family without a tip. */
function signetFamilyInspection(
  network: EsploraEndpointChainNetwork,
  signetWarning: string,
): EsploraFallbackChainInspection {
  if (network === 'signet') return { action: 'save-with-warning', message: signetWarning }
  return {
    action: 'reject',
    message: chainMismatchMessage('Signet or Mutinynet', expectedChain(network)),
  }
}

async function probeUnknownEsploraChain(url: string): Promise<ProbedEsploraChain> {
  const base = normalizeEsploraBaseUrl(url)
  if (base == null) return { status: 'unreachable' }
  let genesisHash: string
  try {
    genesisHash = (await readEsploraText(`${base}/block-height/0`)).toLowerCase()
  } catch {
    return { status: 'unreachable' }
  }
  if (genesisHash === ESPLORA_GENESIS_HASH.mainnet) return { status: 'chain', chain: 'mainnet' }
  if (genesisHash === ESPLORA_GENESIS_HASH.testnet4) return { status: 'chain', chain: 'testnet4' }
  if (genesisHash === ESPLORA_GENESIS_HASH.testnet3) return { status: 'chain', chain: 'testnet3' }
  if (genesisHash !== ESPLORA_GENESIS_HASH.signet) return { status: 'different-chain' }
  return classifySignetFamilyTip(base)
}

async function classifySignetFamilyTip(base: string): Promise<ProbedEsploraChain> {
  let tipHeight: number
  try {
    tipHeight = Number((await readEsploraText(`${base}/blocks/tip/height`)).trim())
  } catch {
    return { status: 'signet-family-tip-unreadable' }
  }
  if (!Number.isInteger(tipHeight) || tipHeight < 0) {
    return { status: 'signet-family-tip-unreadable' }
  }
  if (tipHeight === 0) return { status: 'signet-family-unknown-tip' }
  if (tipHeight >= SIGNET_MUTINYNET_HEIGHT_BOUNDARY) {
    return { status: 'chain', chain: 'mutinynet' }
  }
  return { status: 'chain', chain: 'signet' }
}

function chainMismatchMessage(foundLabel: string, expected: KnownEsploraChain): string {
  return `This endpoint is ${foundLabel}. This network is ${CHAIN_LABEL[expected]}.`
}

async function readEsploraText(url: string): Promise<string> {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(ESPLORA_CHAIN_PROBE_TIMEOUT_MS),
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return (await response.text()).trim()
}
