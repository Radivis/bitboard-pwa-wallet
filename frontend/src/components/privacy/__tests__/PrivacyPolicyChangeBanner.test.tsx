import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Kysely } from 'kysely'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PrivacyPolicyChangeBanner } from '@/components/privacy/PrivacyPolicyChangeBanner'
import type { Database } from '@/db/schema'
import { readSetting } from '@/db/settings-rows'
import { createTestDatabase } from '@/db/test-helpers'
import {
  PRIVACY_POLICY_REVISION_ID,
  PRIVACY_POLICY_REVISION_SETTING_KEY,
} from '@/lib/inbox/product-notice-constants'

const dbHolder = vi.hoisted(() => ({
  current: null as Kysely<Database> | null,
}))

vi.mock('@/db/database', () => ({
  getDatabase: () => {
    if (dbHolder.current == null) throw new Error('test database is not open')
    return dbHolder.current
  },
  ensureSchemaAndDataMigrated: async () => {},
}))

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    Link: ({
      children,
      to,
      onClick,
    }: {
      children: React.ReactNode
      to: string
      onClick?: () => void
    }) => (
      <a href={to} onClick={onClick}>
        {children}
      </a>
    ),
  }
})

function renderBanner() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <PrivacyPolicyChangeBanner />
    </QueryClientProvider>,
  )
}

describe('PrivacyPolicyChangeBanner', () => {
  let walletDb: Kysely<Database>

  beforeEach(async () => {
    walletDb = await createTestDatabase()
    dbHolder.current = walletDb
  })

  afterEach(async () => {
    dbHolder.current = null
    await walletDb.destroy()
  })

  it('dismisses from either action and stays dismissed for this revision', async () => {
    const user = userEvent.setup()
    const { unmount } = renderBanner()
    expect(
      await screen.findByRole('region', { name: 'Privacy policy changes' }),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Dismiss' }))
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Privacy policy changes' })).toBeNull()
    })
    await expect(
      readSetting(walletDb, PRIVACY_POLICY_REVISION_SETTING_KEY),
    ).resolves.toBe(PRIVACY_POLICY_REVISION_ID)

    unmount()
    renderBanner()
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Privacy policy changes' })).toBeNull()
    })
  })

  it('dismisses when the changes link is used', async () => {
    const user = userEvent.setup()
    renderBanner()
    const reviewChanges = await screen.findByRole('link', { name: 'Review changes' })
    expect(reviewChanges).toHaveAttribute('href', '/privacy/changes')

    await user.click(reviewChanges)
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Privacy policy changes' })).toBeNull()
    })
    await expect(
      readSetting(walletDb, PRIVACY_POLICY_REVISION_SETTING_KEY),
    ).resolves.toBe(PRIVACY_POLICY_REVISION_ID)
  })
})
