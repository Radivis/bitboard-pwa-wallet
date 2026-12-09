import {
  ESPLORA_PROVIDER_BASES,
  ESPLORA_PROVIDER_IDS,
  normalizeEsploraBaseUrl,
  type EsploraProviderId,
  type EsploraProxyNetwork,
} from '@/lib/esplora/esplora-service-whitelist'
import { SIGNET_MUTINYNET_HEIGHT_BOUNDARY } from '@/lib/wallet/signet-mutinynet-chain-classifier'

/** Chains a public Esplora base or a genesis hash can be pinned to. */
export type KnownEsploraChain = 'mainnet' | 'testnet4' | 'testnet3' | 'signet' | 'mutinynet'

export type EsploraFallbackChainNetwork = 'mainnet' | 'testnet' | 'signet'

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
      chains.set(normalized, chainForAllowlistedBase(providerId, network))
    }
  }
  return chains
}

/** `legacy` testnet is testnet3. The app's `testnet` network is testnet4. */
function chainForAllowlistedBase(
  providerId: EsploraProviderId,
  network: EsploraProxyNetwork,
): KnownEsploraChain {
  if (providerId === 'legacy') return 'testnet3'
  if (network === 'testnet') return 'testnet4'
  return network
}

function expectedChain(network: EsploraFallbackChainNetwork): KnownEsploraChain {
  if (network === 'testnet') return 'testnet4'
  return network
}

export function knownEsploraChainForBaseUrl(url: string): KnownEsploraChain | null {
  const normalized = normalizeEsploraBaseUrl(url)
  if (normalized == null) return null
  return KNOWN_CHAIN_BY_NORMALIZED_BASE.get(normalized) ?? null
}

/** Message when a known public base is a different chain than the fallback network. */
export function knownFallbackChainMismatch(
  url: string,
  network: EsploraFallbackChainNetwork,
): string | null {
  const known = knownEsploraChainForBaseUrl(url)
  if (known == null) return null
  const expected = expectedChain(network)
  if (known === expected) return null
  return chainMismatchMessage(CHAIN_LABEL[known], expected)
}

export function isEsploraFallbackChainRejectionMessage(message: string): boolean {
  return (
    message.startsWith('This endpoint is ') ||
    message.startsWith('This endpoint serves a different chain.')
  )
}

/**
 * Known bases are compared locally. An unknown URL is asked for its genesis hash,
 * then the Signet/Mutinynet tip boundary when that genesis is the signet genesis.
 * A probe that cannot reach the server does not block the save.
 * A signet genesis whose tip height cannot be read is rejected on mainnet and testnet.
 */
export async function inspectEsploraFallbackChain(
  url: string,
  network: EsploraFallbackChainNetwork,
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
  network: EsploraFallbackChainNetwork,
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
