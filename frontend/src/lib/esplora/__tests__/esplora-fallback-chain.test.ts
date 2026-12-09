import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ESPLORA_GENESIS_HASH,
  inspectEsploraFallbackChain,
  knownFallbackChainMismatch,
} from '@/lib/esplora/esplora-fallback-chain'
import { SIGNET_MUTINYNET_HEIGHT_BOUNDARY } from '@/lib/wallet/signet-mutinynet-chain-classifier'

const CUSTOM_BASE = 'https://esplora.example/api'

function stubEsploraFetch(handler: (url: string) => Response): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => handler(String(input))),
  )
}

describe('known fallback bases', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('rejects testnet3, mainnet Blockstream, and Mutinynet on the wrong network', () => {
    expect(
      knownFallbackChainMismatch('https://blockstream.info/testnet/api', 'testnet'),
    ).toBe('This endpoint is testnet3. This network is testnet4.')
    expect(knownFallbackChainMismatch('https://blockstream.info/api', 'testnet')).toBe(
      'This endpoint is mainnet. This network is testnet4.',
    )
    expect(knownFallbackChainMismatch('https://mempool.space/testnet/api', 'testnet')).toBe(
      'This endpoint is testnet3. This network is testnet4.',
    )
    expect(knownFallbackChainMismatch('https://mutinynet.com/api', 'signet')).toBe(
      'This endpoint is Mutinynet. This network is Signet.',
    )
  })

  it('accepts the Blockstream base that matches the network without a probe', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    await expect(
      inspectEsploraFallbackChain('https://blockstream.info/testnet4/api/', 'testnet'),
    ).resolves.toEqual({ action: 'save' })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('unknown fallback URLs', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('saves when the genesis probe cannot reach the server', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))

    await expect(inspectEsploraFallbackChain(CUSTOM_BASE, 'testnet')).resolves.toEqual({
      action: 'save-with-warning',
      message: 'Could not verify which chain this endpoint serves. It was saved anyway.',
    })
  })

  it('rejects a genesis hash for a different chain', async () => {
    stubEsploraFetch((url) => {
      if (url.endsWith('/block-height/0')) return new Response(ESPLORA_GENESIS_HASH.mainnet)
      return new Response('missing', { status: 404 })
    })

    await expect(inspectEsploraFallbackChain(CUSTOM_BASE, 'testnet')).resolves.toEqual({
      action: 'reject',
      message: 'This endpoint is mainnet. This network is testnet4.',
    })
  })

  it('rejects an unrecognized genesis hash', async () => {
    stubEsploraFetch(() => new Response('0f9188f13cb7b2c71f2a335e3a4fc328bf5beb436012afca590b1a11466e2206'))

    await expect(inspectEsploraFallbackChain(CUSTOM_BASE, 'signet')).resolves.toEqual({
      action: 'reject',
      message: 'This endpoint serves a different chain. This network is Signet.',
    })
  })

  it('uses the tip height to separate Signet from Mutinynet', async () => {
    stubEsploraFetch((url) => {
      if (url.endsWith('/block-height/0')) return new Response(ESPLORA_GENESIS_HASH.signet)
      if (url.endsWith('/blocks/tip/height')) return new Response('120000')
      return new Response('missing', { status: 404 })
    })
    await expect(inspectEsploraFallbackChain(CUSTOM_BASE, 'signet')).resolves.toEqual({
      action: 'save',
    })

    stubEsploraFetch((url) => {
      if (url.endsWith('/block-height/0')) return new Response(ESPLORA_GENESIS_HASH.signet)
      if (url.endsWith('/blocks/tip/height')) {
        return new Response(String(SIGNET_MUTINYNET_HEIGHT_BOUNDARY))
      }
      return new Response('missing', { status: 404 })
    })
    await expect(inspectEsploraFallbackChain(CUSTOM_BASE, 'signet')).resolves.toEqual({
      action: 'reject',
      message: 'This endpoint is Mutinynet. This network is Signet.',
    })
  })

  it('saves a genesis-only signet tip and rejects that tip on mainnet', async () => {
    stubEsploraFetch((url) => {
      if (url.endsWith('/block-height/0')) return new Response(ESPLORA_GENESIS_HASH.signet)
      if (url.endsWith('/blocks/tip/height')) return new Response('0')
      return new Response('missing', { status: 404 })
    })

    await expect(inspectEsploraFallbackChain(CUSTOM_BASE, 'signet')).resolves.toEqual({
      action: 'save-with-warning',
      message:
        'Could not tell Signet from Mutinynet because the tip is still the genesis block. It was saved anyway.',
    })
    await expect(inspectEsploraFallbackChain(CUSTOM_BASE, 'mainnet')).resolves.toEqual({
      action: 'reject',
      message: 'This endpoint is Signet or Mutinynet. This network is mainnet.',
    })
  })

  it('rejects a signet genesis on mainnet and testnet when the tip height cannot be read', async () => {
    stubEsploraFetch((url) => {
      if (url.endsWith('/block-height/0')) return new Response(ESPLORA_GENESIS_HASH.signet)
      return new Response('missing', { status: 404 })
    })

    await expect(inspectEsploraFallbackChain(CUSTOM_BASE, 'mainnet')).resolves.toEqual({
      action: 'reject',
      message: 'This endpoint is Signet or Mutinynet. This network is mainnet.',
    })
    await expect(inspectEsploraFallbackChain(CUSTOM_BASE, 'testnet')).resolves.toEqual({
      action: 'reject',
      message: 'This endpoint is Signet or Mutinynet. This network is testnet4.',
    })

    stubEsploraFetch((url) => {
      if (url.endsWith('/block-height/0')) return new Response(ESPLORA_GENESIS_HASH.signet)
      if (url.endsWith('/blocks/tip/height')) return new Response('not-a-height')
      return new Response('missing', { status: 404 })
    })
    await expect(inspectEsploraFallbackChain(CUSTOM_BASE, 'mainnet')).resolves.toEqual({
      action: 'reject',
      message: 'This endpoint is Signet or Mutinynet. This network is mainnet.',
    })
  })

  it('saves a signet fallback when the tip height cannot be read', async () => {
    stubEsploraFetch((url) => {
      if (url.endsWith('/block-height/0')) return new Response(ESPLORA_GENESIS_HASH.signet)
      return new Response('missing', { status: 404 })
    })

    await expect(inspectEsploraFallbackChain(CUSTOM_BASE, 'signet')).resolves.toEqual({
      action: 'save-with-warning',
      message:
        'Could not tell Signet from Mutinynet because the tip height could not be read. It was saved anyway.',
    })
  })
})
