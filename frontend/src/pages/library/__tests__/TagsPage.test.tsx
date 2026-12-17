import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router'

import { TagsPage } from '@/pages/library/TagsPage'

const setBookmark = vi.hoisted(() => vi.fn())
import { isLibraryTagId, type LibraryTagId } from '@/lib/library/tags'
import { useLibraryFilterSortStore } from '@/stores/libraryFilterSortStore'

vi.mock('@/db/hooks', () => ({
  useLibraryBookmarks: () => ({ data: new Set<string>(), isLoading: false }),
  useSetArticleBookmark: () => ({
    mutateAsync: setBookmark,
    isPending: false,
    variables: undefined,
  }),
  usePendingBookmarkSlugs: () => new Set<string>(),
}))

function renderTagsPage(initialEntry: string) {
  const rootRoute = createRootRoute({ component: Outlet })
  const tagsRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/library/tags',
    validateSearch: (search: Record<string, unknown>): { tag?: LibraryTagId } => {
      const tagFromSearch = search.tag
      if (typeof tagFromSearch !== 'string' || !isLibraryTagId(tagFromSearch)) return {}
      return { tag: tagFromSearch }
    },
    component: TagsPage,
  })
  const articleRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/library/articles/$slug',
    component: () => null,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([tagsRoute, articleRoute]),
    history: createMemoryHistory({ initialEntries: [initialEntry] }),
  })
  return render(<RouterProvider router={router} />)
}

function tagSection(tagId: string) {
  return document.getElementById(`library-tag-${tagId}`)
}

const designTokensPath = resolve(dirname(fileURLToPath(import.meta.url)), '../../../design-tokens.css')
const designTokens = readFileSync(designTokensPath, 'utf8')

describe('TagsPage', () => {
  beforeEach(() => {
    setBookmark.mockReset()
    Element.prototype.scrollIntoView = vi.fn()
    useLibraryFilterSortStore.setState({
      query: '',
      minimumLevel: 1,
      maximumLevel: 5,
      sort: 'title-asc',
      scope: 'all',
    })
  })

  it('hides a tag whose articles are all outside the level range', async () => {
    useLibraryFilterSortStore.setState({ minimumLevel: 5, maximumLevel: 5 })
    renderTagsPage('/library/tags')

    await waitFor(() => {
      expect(tagSection('elliptic-curves')).not.toBeNull()
    })
    expect(tagSection('wallets')).toBeNull()
  })

  it('keeps the tag named in the address even when none of its articles match', async () => {
    useLibraryFilterSortStore.setState({ minimumLevel: 5, maximumLevel: 5 })
    renderTagsPage('/library/tags?tag=wallets')

    await waitFor(() => {
      expect(tagSection('wallets')).not.toBeNull()
    })
    expect(screen.getByText('No articles in this tag match the current filters.')).toBeInTheDocument()
  })

  it('shows one page message when every tag is filtered out', async () => {
    useLibraryFilterSortStore.setState({ query: 'zzzz-not-an-article' })
    renderTagsPage('/library/tags')

    expect(await screen.findByText('No articles match the current filters.')).toBeInTheDocument()
    expect(document.querySelector('[id^="library-tag-"]')).toBeNull()
  })

  it('names an inverted level range instead of a failed search', async () => {
    useLibraryFilterSortStore.setState({ minimumLevel: 4, maximumLevel: 2 })
    renderTagsPage('/library/tags')

    expect(
      await screen.findByText(
        'No article can have a minimum level higher than the maximum level. This logic implies that you see no articles here.',
      ),
    ).toBeInTheDocument()
    expect(document.querySelector('[id^="library-tag-"]')).toBeNull()
  })

  it('shows the empty-bookmarks message when Bookmarked matches nothing', async () => {
    useLibraryFilterSortStore.setState({ scope: 'bookmarks' })
    renderTagsPage('/library/tags')

    expect(
      await screen.findByText('No bookmarks yet. Open an article and tap the bookmark to add one.'),
    ).toBeInTheDocument()
    expect(document.querySelector('[id^="library-tag-"]')).toBeNull()
  })

  it('saves a bookmark from an open tag section', async () => {
    const user = userEvent.setup()
    renderTagsPage('/library/tags?tag=wallets')

    await waitFor(() => {
      expect(tagSection('wallets')).toHaveProperty('open', true)
    })
    const walletsSection = tagSection('wallets')
    if (walletsSection == null) throw new Error('Wallets section was not rendered')
    await user.click(
      within(walletsSection).getByRole('button', { name: 'Add What is a wallet to bookmarks' }),
    )

    expect(setBookmark).toHaveBeenCalledWith({
      articleSlug: 'what-is-a-wallet',
      isBookmarked: true,
    })
  })

  it('gives the tag summary the card radius so the focus ring follows the card', async () => {
    renderTagsPage('/library/tags')

    const details = await waitFor(() => {
      const section = tagSection('bitcoin')
      expect(section).not.toBeNull()
      return section
    })
    const summary = details?.querySelector('summary')
    const card = details?.parentElement
    expect(summary).toBeInstanceOf(HTMLElement)
    expect(card).toHaveAttribute('data-slot', 'design-card')
    expect(card).toHaveAttribute('data-corner-size', 'regular')
    expect(card?.className).toContain('rounded-[32px]')

    const disclosureRulesStart = designTokens.indexOf('[data-slot="design-card"][data-corner-size="small"]')
    const disclosureRules = designTokens.slice(disclosureRulesStart, disclosureRulesStart + 900)
    expect(disclosureRules).toContain('--design-card-corner-radius: 20px')
    expect(disclosureRules).toContain('--design-card-corner-radius: 32px')
    expect(disclosureRules).toContain('--design-card-corner-radius: 44px')
    expect(disclosureRules).toContain('[data-slot="design-card"] > details > summary')
    expect(disclosureRules).toContain('border-radius: var(--design-card-corner-radius)')
    expect(disclosureRules).toContain('[data-slot="design-card"] > details[open] > summary')
    expect(disclosureRules).toContain('border-bottom-left-radius: 0')
    expect(disclosureRules).toContain('border-bottom-right-radius: 0')
  })
})