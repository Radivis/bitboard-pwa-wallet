import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { renderWithProviders } from '@/test-utils/test-providers'
import { useWalletStore } from '@/stores/walletStore'
import {
  resetSettingsTableTestDouble,
  settingsTableRows as settings,
} from '@/test-utils/settings-table-test-double'

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}))

vi.mock('@/db/storage-adapter', () => ({
  sqliteStorage: {
    getItem: async () => null,
    setItem: async () => undefined,
    removeItem: async () => undefined,
  },
}))

vi.mock('@/db/database', async () => {
  const { settingsTableDatabaseDouble } = await import(
    '@/test-utils/settings-table-test-double'
  )
  return {
    ensureSchemaAndDataMigrated: vi.fn(async () => undefined),
    getDatabase: () => settingsTableDatabaseDouble,
  }
})

import { EsploraUrlSettings } from '@/components/settings/EsploraUrlSettings'
import { ESPLORA_ENDPOINT_SAVE_NETWORK_CHANGED_MESSAGE } from '@/hooks/useEsploraEndpointSettings'
import { ESPLORA_GENESIS_HASH } from '@/lib/esplora/esplora-fallback-chain'
import {
  DEFAULT_ESPLORA_FALLBACK_URLS,
  EMPTY_ESPLORA_FALLBACK_URL_MESSAGE,
} from '@/lib/esplora/esplora-fallback-settings'
import { DEFAULT_ESPLORA_URLS } from '@/lib/wallet/bitcoin-utils'

async function replaceInput(user: ReturnType<typeof userEvent.setup>, input: HTMLElement, nextValue: string) {
  const field = input.closest('[data-slot="design-input"]')
  if (field == null) throw new Error('Esplora input is missing its field')
  await user.click(within(field as HTMLElement).getByRole('button', { name: 'Clear' }))
  await user.type(input, nextValue)
}

describe('EsploraUrlSettings fallback', () => {
  beforeEach(() => {
    resetSettingsTableTestDouble()
    vi.mocked(toast.success).mockClear()
    vi.mocked(toast.error).mockClear()
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    useWalletStore.setState({ networkMode: 'mainnet', loadedDescriptorWallet: null })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('shows the Blockstream URL and an unchecked Use fallback box on mainnet', async () => {
    renderWithProviders(<EsploraUrlSettings />)

    expect(await screen.findByLabelText('Fallback endpoint')).toHaveValue(
      'https://blockstream.info/api',
    )
    expect(screen.getByRole('checkbox', { name: 'Use fallback' })).not.toBeChecked()
  })

  it('saves the primary URL, fallback URL, and flag from one button', async () => {
    const user = userEvent.setup()
    renderWithProviders(<EsploraUrlSettings />)

    const primary = await screen.findByLabelText('Endpoint URL')
    const fallback = screen.getByLabelText('Fallback endpoint')
    await replaceInput(user, primary, 'https://mempool.example/api')
    await replaceInput(user, fallback, 'https://esplora.example/api')
    await user.click(screen.getByRole('checkbox', { name: 'Use fallback' }))
    await user.click(screen.getByRole('button', { name: 'Save Endpoint Data' }))

    await waitFor(() => {
      expect(settings.get('custom_esplora_url_mainnet')).toBe('https://mempool.example/api')
    })
    expect(settings.get('esplora_fallback_url_mainnet')).toBe('https://esplora.example/api')
    expect(settings.get('esplora_fallback_enabled_mainnet')).toBe('1')
  })

  it('shows an empty fallback error and does not save the primary URL', async () => {
    const user = userEvent.setup()
    renderWithProviders(<EsploraUrlSettings />)

    const primary = await screen.findByLabelText('Endpoint URL')
    const fallback = screen.getByLabelText('Fallback endpoint')
    await replaceInput(user, primary, 'https://mempool.example/api')
    const fallbackField = fallback.closest('[data-slot="design-input"]')
    if (fallbackField == null) throw new Error('Fallback input is missing its field')
    await user.click(within(fallbackField as HTMLElement).getByRole('button', { name: 'Clear' }))

    expect(screen.getByRole('alert')).toHaveTextContent(EMPTY_ESPLORA_FALLBACK_URL_MESSAGE)
    await user.click(screen.getByRole('button', { name: 'Save Endpoint Data' }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Save Endpoint Data' })).toBeEnabled()
    })
    expect(settings.has('custom_esplora_url_mainnet')).toBe(false)
  })

  it('replaces a stored testnet3 endpoint with the network defaults', async () => {
    useWalletStore.setState({ networkMode: 'testnet', loadedDescriptorWallet: null })
    settings.set('custom_esplora_url_testnet', 'https://blockstream.info/testnet/api')
    settings.set('esplora_fallback_url_testnet', 'https://mempool.space/testnet/api')
    settings.set('esplora_fallback_enabled_testnet', '1')
    renderWithProviders(<EsploraUrlSettings />)

    await waitFor(() => {
      expect(screen.getByRole('checkbox', { name: 'Use fallback' })).toBeChecked()
    })
    expect(screen.getByLabelText('Endpoint URL')).toHaveValue(DEFAULT_ESPLORA_URLS.testnet)
    expect(screen.getByLabelText('Fallback endpoint')).toHaveValue(
      DEFAULT_ESPLORA_FALLBACK_URLS.testnet,
    )
    expect(screen.queryByText('Custom')).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save Endpoint Data' })).toBeEnabled()
    await waitFor(() => {
      expect(settings.has('custom_esplora_url_testnet')).toBe(false)
      expect(settings.has('esplora_fallback_url_testnet')).toBe(false)
    })
    expect(settings.get('esplora_fallback_enabled_testnet')).toBe('1')
  })

  it('shows a testnet3 primary under the endpoint field and does not save', async () => {
    useWalletStore.setState({ networkMode: 'testnet', loadedDescriptorWallet: null })
    const user = userEvent.setup()
    renderWithProviders(<EsploraUrlSettings />)

    const primary = await screen.findByLabelText('Endpoint URL')
    await replaceInput(user, primary, 'https://blockstream.info/testnet/api')

    expect(screen.getByRole('alert')).toHaveTextContent(
      'This endpoint is testnet3. This network is testnet4.',
    )
    expect(screen.getByRole('button', { name: 'Save Endpoint Data' })).toBeDisabled()
    expect(settings.size).toBe(0)
  })

  it('shows a probed wrong-chain primary under the endpoint field and does not save', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).endsWith('/block-height/0')) {
          return new Response(ESPLORA_GENESIS_HASH.testnet4)
        }
        return new Response('missing', { status: 404 })
      }),
    )
    const user = userEvent.setup()
    renderWithProviders(<EsploraUrlSettings />)

    const primary = await screen.findByLabelText('Endpoint URL')
    await replaceInput(user, primary, 'https://custom.example/api')
    await user.click(screen.getByRole('button', { name: 'Save Endpoint Data' }))

    const primaryAlert = await screen.findByRole('alert')
    expect(primaryAlert).toHaveAttribute('id', 'esplora-primary-chain-error')
    expect(primaryAlert).toHaveTextContent('This endpoint is testnet4. This network is mainnet.')
    expect(primary).toHaveAttribute('aria-describedby', 'esplora-primary-chain-error')
    expect(screen.getByLabelText('Fallback endpoint')).not.toHaveAttribute('aria-describedby')
    expect(settings.size).toBe(0)
  })

  it('shows a known chain mismatch under the fallback field and does not save', async () => {
    useWalletStore.setState({ networkMode: 'testnet', loadedDescriptorWallet: null })
    const user = userEvent.setup()
    renderWithProviders(<EsploraUrlSettings />)

    const fallback = await screen.findByLabelText('Fallback endpoint')
    await replaceInput(user, fallback, 'https://blockstream.info/testnet/api')

    expect(screen.getByRole('alert')).toHaveTextContent(
      'This endpoint is testnet3. This network is testnet4.',
    )
    expect(screen.getByRole('button', { name: 'Save Endpoint Data' })).toBeDisabled()
    expect(settings.size).toBe(0)
  })

  it('cancels the save and shows an error when the network changes during the chain probe', async () => {
    let releaseProbe: ((response: Response) => void) | undefined
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            releaseProbe = resolve
          }),
      ),
    )
    const user = userEvent.setup()
    renderWithProviders(<EsploraUrlSettings />)

    const fallback = await screen.findByLabelText('Fallback endpoint')
    await replaceInput(user, fallback, 'https://esplora.example/api')
    await user.click(screen.getByRole('button', { name: 'Save Endpoint Data' }))
    await waitFor(() => {
      expect(fetch).toHaveBeenCalled()
    })

    useWalletStore.setState({ networkMode: 'signet', loadedDescriptorWallet: null })
    releaseProbe?.(new Response('missing', { status: 404 }))

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(ESPLORA_ENDPOINT_SAVE_NETWORK_CHANGED_MESSAGE)
    })
    expect(toast.success).not.toHaveBeenCalled()
    expect(settings.size).toBe(0)
  })

  it('shows that an unreachable custom fallback was saved anyway', async () => {
    const user = userEvent.setup()
    renderWithProviders(<EsploraUrlSettings />)

    const fallback = await screen.findByLabelText('Fallback endpoint')
    await replaceInput(user, fallback, 'https://esplora.example/api')
    await user.click(screen.getByRole('checkbox', { name: 'Use fallback' }))
    await user.click(screen.getByRole('button', { name: 'Save Endpoint Data' }))

    expect(
      await screen.findByText(
        'Could not verify which chain this endpoint serves. It was saved anyway.',
      ),
    ).toBeInTheDocument()
    expect(settings.get('esplora_fallback_url_mainnet')).toBe('https://esplora.example/api')
  })

  it('restores the fallback draft without writing', async () => {
    const user = userEvent.setup()
    renderWithProviders(<EsploraUrlSettings />)

    const fallback = await screen.findByLabelText('Fallback endpoint')
    await replaceInput(user, fallback, 'https://esplora.example/api')
    const resetButtons = screen.getAllByRole('button', { name: 'Reset to default' })
    await user.click(resetButtons[1]!)

    expect(fallback).toHaveValue('https://blockstream.info/api')
    expect(settings.size).toBe(0)
  })

  it('hides the fallback fields on mutinynet and regtest', async () => {
    useWalletStore.setState({ networkMode: 'mutinynet', loadedDescriptorWallet: null })
    const { unmount } = renderWithProviders(<EsploraUrlSettings />)
    expect(await screen.findByRole('button', { name: 'Save Endpoint Data' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Fallback endpoint')).not.toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: 'Use fallback' })).not.toBeInTheDocument()

    unmount()
    useWalletStore.setState({ networkMode: 'regtest', loadedDescriptorWallet: null })
    renderWithProviders(<EsploraUrlSettings />)
    expect(await screen.findByRole('button', { name: 'Save Endpoint Data' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Fallback endpoint')).not.toBeInTheDocument()
  })
})
