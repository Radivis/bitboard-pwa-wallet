import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  failNextSettingsWrite,
  resetSettingsTableTestDouble,
  settingsTableRows as settings,
} from '@/test-utils/settings-table-test-double'

vi.mock('@/db/database', async () => {
  const { settingsTableDatabaseDouble } = await import(
    '@/test-utils/settings-table-test-double'
  )
  return {
    ensureSchemaAndDataMigrated: vi.fn(async () => undefined),
    getDatabase: () => settingsTableDatabaseDouble,
  }
})

import {
  ESPLORA_GENESIS_HASH,
  EsploraEndpointChainRejection,
} from '@/lib/esplora/esplora-fallback-chain'
import {
  DEFAULT_ESPLORA_FALLBACK_URLS,
  EMPTY_ESPLORA_FALLBACK_URL_MESSAGE,
  loadEsploraFallbackPreference,
  saveEsploraEndpointData,
} from '@/lib/esplora/esplora-fallback-settings'
import { DEFAULT_ESPLORA_URLS } from '@/lib/wallet/bitcoin-utils'

const UNVERIFIED_CHAIN_MESSAGE =
  'Could not verify which chain this endpoint serves. It was saved anyway.'

describe('saveEsploraEndpointData', () => {
  beforeEach(() => {
    resetSettingsTableTestDouble()
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('stores nothing when the defaults are saved with Use fallback off', async () => {
    await saveEsploraEndpointData({
      network: 'mainnet',
      primaryUrl: DEFAULT_ESPLORA_URLS.mainnet,
      fallbackUrl: 'https://blockstream.info/api',
      useFallback: false,
    })

    expect([...settings.keys()]).toEqual([])
    await expect(loadEsploraFallbackPreference('mainnet')).resolves.toEqual({
      url: null,
      enabled: false,
    })
  })

  it('stores the primary URL, a custom fallback URL, and the flag together', async () => {
    await saveEsploraEndpointData({
      network: 'testnet',
      primaryUrl: 'https://mempool.example/api',
      fallbackUrl: 'https://esplora.example/api',
      useFallback: true,
    })

    expect(settings.get('custom_esplora_url_testnet')).toBe('https://mempool.example/api')
    expect(settings.get('esplora_fallback_url_testnet')).toBe('https://esplora.example/api')
    expect(settings.get('esplora_fallback_enabled_testnet')).toBe('1')
    await expect(loadEsploraFallbackPreference('testnet')).resolves.toEqual({
      url: 'https://esplora.example/api',
      enabled: true,
    })
  })

  it('drops the flag row when Use fallback is saved off', async () => {
    settings.set('esplora_fallback_enabled_signet', '1')
    settings.set('esplora_fallback_url_signet', 'https://esplora.example/api')

    await saveEsploraEndpointData({
      network: 'signet',
      primaryUrl: DEFAULT_ESPLORA_URLS.signet,
      fallbackUrl: 'https://esplora.example/api',
      useFallback: false,
    })

    expect(settings.has('esplora_fallback_enabled_signet')).toBe(false)
    expect(settings.get('esplora_fallback_url_signet')).toBe('https://esplora.example/api')
    await expect(loadEsploraFallbackPreference('signet')).resolves.toEqual({
      url: 'https://esplora.example/api',
      enabled: false,
    })
  })

  it('keeps the previous endpoint rows when a later settings write fails', async () => {
    settings.set('custom_esplora_url_mainnet', 'https://old.example/api')
    failNextSettingsWrite('esplora_fallback_enabled_mainnet')

    await expect(
      saveEsploraEndpointData({
        network: 'mainnet',
        primaryUrl: 'https://new.example/api',
        fallbackUrl: 'https://esplora.example/api',
        useFallback: true,
      }),
    ).rejects.toThrow('settings write failed')

    expect(settings.get('custom_esplora_url_mainnet')).toBe('https://old.example/api')
    expect(settings.has('esplora_fallback_url_mainnet')).toBe(false)
    expect(settings.has('esplora_fallback_enabled_mainnet')).toBe(false)
  })

  it('rejects an empty fallback URL before writing the primary URL', async () => {
    settings.set('custom_esplora_url_mainnet', 'https://old.example/api')

    await expect(
      saveEsploraEndpointData({
        network: 'mainnet',
        primaryUrl: 'https://new.example/api',
        fallbackUrl: '   ',
        useFallback: false,
      }),
    ).rejects.toThrow(EMPTY_ESPLORA_FALLBACK_URL_MESSAGE)

    expect(settings.get('custom_esplora_url_mainnet')).toBe('https://old.example/api')
    expect(settings.has('esplora_fallback_url_mainnet')).toBe(false)
  })

  it('rejects a known fallback from another chain before writing the primary URL', async () => {
    settings.set('custom_esplora_url_testnet', 'https://old.example/api')
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    await expect(
      saveEsploraEndpointData({
        network: 'testnet',
        primaryUrl: DEFAULT_ESPLORA_URLS.testnet,
        fallbackUrl: 'https://blockstream.info/testnet/api',
        useFallback: false,
      }),
    ).rejects.toThrow('This endpoint is testnet3. This network is testnet4.')

    expect(settings.get('custom_esplora_url_testnet')).toBe('https://old.example/api')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('rejects a testnet3 primary URL before writing', async () => {
    settings.set('custom_esplora_url_testnet', 'https://old.example/api')

    await expect(
      saveEsploraEndpointData({
        network: 'testnet',
        primaryUrl: 'https://blockstream.info/testnet/api',
        fallbackUrl: 'https://blockstream.info/testnet4/api',
        useFallback: false,
      }),
    ).rejects.toThrow('This endpoint is testnet3. This network is testnet4.')

    expect(settings.get('custom_esplora_url_testnet')).toBe('https://old.example/api')
  })

  it('saves an unreachable custom fallback and reports that the chain was not verified', async () => {
    const saved = await saveEsploraEndpointData({
      network: 'mainnet',
      primaryUrl: 'https://mempool.example/api',
      fallbackUrl: 'https://esplora.example/api',
      useFallback: true,
    })

    expect(saved.primaryChainWarning).toBe(UNVERIFIED_CHAIN_MESSAGE)
    expect(saved.chainWarning).toBe(UNVERIFIED_CHAIN_MESSAGE)
    expect(settings.get('custom_esplora_url_mainnet')).toBe('https://mempool.example/api')
    expect(settings.get('esplora_fallback_url_mainnet')).toBe('https://esplora.example/api')
  })

  it('saves an unreachable custom primary and reports that only that chain was not verified', async () => {
    const saved = await saveEsploraEndpointData({
      network: 'mainnet',
      primaryUrl: 'https://mempool.example/api',
      fallbackUrl: DEFAULT_ESPLORA_FALLBACK_URLS.mainnet,
      useFallback: false,
    })

    expect(saved.primaryChainWarning).toBe(UNVERIFIED_CHAIN_MESSAGE)
    expect(saved.chainWarning).toBeNull()
    expect(settings.get('custom_esplora_url_mainnet')).toBe('https://mempool.example/api')
    expect(settings.has('esplora_fallback_url_mainnet')).toBe(false)
  })

  it('rejects a probed primary from another chain before writing', async () => {
    settings.set('custom_esplora_url_testnet', 'https://old.example/api')
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith('/block-height/0')) {
        return new Response(ESPLORA_GENESIS_HASH.mainnet)
      }
      return new Response('missing', { status: 404 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const rejection = saveEsploraEndpointData({
      network: 'testnet',
      primaryUrl: 'https://custom.example/api',
      fallbackUrl: DEFAULT_ESPLORA_FALLBACK_URLS.testnet,
      useFallback: false,
    })

    await expect(rejection).rejects.toBeInstanceOf(EsploraEndpointChainRejection)
    await expect(rejection).rejects.toMatchObject({
      endpointField: 'primary',
      message: 'This endpoint is mainnet. This network is testnet4.',
    })
    expect(fetchMock.mock.calls.map((call) => String(call[0]))).toEqual([
      'https://custom.example/api/block-height/0',
    ])
    expect(settings.get('custom_esplora_url_testnet')).toBe('https://old.example/api')
    expect(settings.has('esplora_fallback_url_testnet')).toBe(false)
  })

  it('does not write when the selected network changed after the chain probe', async () => {
    settings.set('custom_esplora_url_mainnet', 'https://old.example/api')

    await expect(
      saveEsploraEndpointData(
        {
          network: 'mainnet',
          primaryUrl: 'https://new.example/api',
          fallbackUrl: 'https://esplora.example/api',
          useFallback: true,
        },
        {
          confirmSelectedNetworkUnchanged: () => {
            throw new Error('network changed')
          },
        },
      ),
    ).rejects.toThrow('network changed')

    expect(fetch).toHaveBeenCalled()
    expect(settings.get('custom_esplora_url_mainnet')).toBe('https://old.example/api')
    expect(settings.has('esplora_fallback_url_mainnet')).toBe(false)
  })

  it('rejects a signet genesis on mainnet when the tip height cannot be read', async () => {
    settings.set('custom_esplora_url_mainnet', 'https://old.example/api')
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).endsWith('/block-height/0')) {
          return new Response(ESPLORA_GENESIS_HASH.signet)
        }
        return new Response('missing', { status: 404 })
      }),
    )

    await expect(
      saveEsploraEndpointData({
        network: 'mainnet',
        primaryUrl: DEFAULT_ESPLORA_URLS.mainnet,
        fallbackUrl: 'https://esplora.example/api',
        useFallback: true,
      }),
    ).rejects.toThrow('This endpoint is Signet or Mutinynet. This network is mainnet.')

    expect(settings.get('custom_esplora_url_mainnet')).toBe('https://old.example/api')
    expect(settings.has('esplora_fallback_url_mainnet')).toBe(false)
  })

  it('rejects a probed genesis from another chain before writing', async () => {
    settings.set('custom_esplora_url_signet', 'https://old.example/api')
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).endsWith('/block-height/0')) {
          return new Response(ESPLORA_GENESIS_HASH.mainnet)
        }
        return new Response('missing', { status: 404 })
      }),
    )

    await expect(
      saveEsploraEndpointData({
        network: 'signet',
        primaryUrl: DEFAULT_ESPLORA_URLS.signet,
        fallbackUrl: 'https://esplora.example/api',
        useFallback: true,
      }),
    ).rejects.toThrow('This endpoint is mainnet. This network is Signet.')

    expect(settings.get('custom_esplora_url_signet')).toBe('https://old.example/api')
    expect(settings.has('esplora_fallback_url_signet')).toBe(false)
  })

  it('does not store a fallback for mutinynet', async () => {
    await saveEsploraEndpointData({
      network: 'mutinynet',
      primaryUrl: 'https://my-mutiny.example/api',
      fallbackUrl: 'https://blockstream.info/api',
      useFallback: true,
    })

    expect(settings.get('custom_esplora_url_mutinynet')).toBe('https://my-mutiny.example/api')
    expect([...settings.keys()].some((key) => key.startsWith('esplora_fallback_'))).toBe(false)
    await expect(loadEsploraFallbackPreference('mutinynet')).resolves.toEqual({
      url: null,
      enabled: false,
    })
  })
})
