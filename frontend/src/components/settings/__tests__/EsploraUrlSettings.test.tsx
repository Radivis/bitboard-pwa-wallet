import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithProviders } from '@/test-utils/test-providers'
import { useWalletStore } from '@/stores/walletStore'

const settings = new Map<string, string>()

function settingsQuery(column: string) {
  return {
    where: (_column: string, _op: string, key: string) => ({
      executeTakeFirst: async () => {
        const value = settings.get(key)
        if (value == null) return undefined
        if (column === 'key') return { key }
        return { value }
      },
    }),
  }
}

vi.mock('@/db/storage-adapter', () => ({
  sqliteStorage: {
    getItem: async () => null,
    setItem: async () => undefined,
    removeItem: async () => undefined,
  },
}))

vi.mock('@/db/database', () => ({
  ensureSchemaAndDataMigrated: vi.fn(async () => undefined),
  getDatabase: () => ({
    selectFrom: () => ({
      select: (column: string) => settingsQuery(column),
    }),
    updateTable: () => ({
      set: (patch: { value: string }) => ({
        where: (_column: string, _op: string, key: string) => ({
          execute: async () => {
            settings.set(key, patch.value)
          },
        }),
      }),
    }),
    insertInto: () => ({
      values: (row: { key: string; value: string }) => ({
        execute: async () => {
          settings.set(row.key, row.value)
        },
      }),
    }),
    deleteFrom: () => ({
      where: (_column: string, _op: string, key: string) => ({
        execute: async () => {
          settings.delete(key)
        },
      }),
    }),
  }),
}))

import { EsploraUrlSettings } from '@/components/settings/EsploraUrlSettings'
import { EMPTY_ESPLORA_FALLBACK_URL_MESSAGE } from '@/lib/esplora/esplora-fallback-settings'

async function replaceInput(user: ReturnType<typeof userEvent.setup>, input: HTMLElement, nextValue: string) {
  const field = input.closest('[data-slot="design-input"]')
  if (field == null) throw new Error('Esplora input is missing its field')
  await user.click(within(field as HTMLElement).getByRole('button', { name: 'Clear' }))
  await user.type(input, nextValue)
}

describe('EsploraUrlSettings fallback', () => {
  beforeEach(() => {
    settings.clear()
    useWalletStore.setState({ networkMode: 'mainnet', loadedDescriptorWallet: null })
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
