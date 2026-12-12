import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import { InboxPage } from '@/pages/inbox/InboxPage'
import { renderWithProviders } from '@/test-utils/test-providers'
import { useFeatureStore } from '@/stores/featureStore'

const CREATED_AT = '2026-12-12T12:00:00.000Z'

vi.mock('@/db/storage-adapter', () => ({
  sqliteStorage: {
    getItem: async () => null,
    setItem: async () => undefined,
    removeItem: async () => undefined,
  },
}))

vi.mock('@/db/database', () => ({
  ensureSchemaAndDataMigrated: async () => undefined,
  getDatabase: () => ({}),
}))

vi.mock('@/db/inbox-notes', () => ({
  listInboxNotes: async () => [
    {
      event_id: 'a'.repeat(64),
      pubkey: 'b'.repeat(64),
      created_at: CREATED_AT,
      content: 'rotate keys',
      category: 'security',
      retracted: 0,
      received_at: CREATED_AT,
      read_at: CREATED_AT,
    },
  ],
  markInboxNotesRead: async () => undefined,
}))

describe('InboxPage', () => {
  beforeEach(() => {
    useFeatureStore.setState({ isAnnouncementsEnabled: false })
  })

  it('titles each note with its category and time, and puts the author in metadata', async () => {
    renderWithProviders(<InboxPage />)

    expect(await screen.findByText('rotate keys')).toBeInTheDocument()
    const title = document.querySelector('[data-slot="design-card-title"]')
    expect(title).toHaveTextContent('Security')
    expect(title).toHaveTextContent(new Date(CREATED_AT).toLocaleString())
    expect(document.querySelector('time')).toHaveAttribute('datetime', CREATED_AT)

    const author = screen.getByText('Bitcoin Codex')
    expect(author.className).toContain('design-type-metadata')
    expect(title).not.toContainElement(author)
  })
})
