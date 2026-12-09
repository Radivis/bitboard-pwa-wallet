import { beforeEach, describe, expect, it, vi } from 'vitest'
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
  EMPTY_ESPLORA_FALLBACK_URL_MESSAGE,
  loadEsploraFallbackPreference,
  saveEsploraEndpointData,
} from '@/lib/esplora/esplora-fallback-settings'
import { DEFAULT_ESPLORA_URLS } from '@/lib/wallet/bitcoin-utils'

describe('saveEsploraEndpointData', () => {
  beforeEach(() => {
    resetSettingsTableTestDouble()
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
