import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router'

import { ArticlePage } from '@/pages/library/ArticlePage'
import { isLibraryTagId, type LibraryTagId } from '@/lib/library/tags'

vi.mock('@/db/hooks', () => ({
  useLibraryBookmarks: () => ({ data: new Set<string>(), isLoading: false }),
  usePendingBookmarkSlugs: () => new Set<string>(),
  useSetArticleBookmark: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
    variables: undefined,
  }),
}))

const SECTION_TITLES = ['In a Nutshell', 'How it Works', 'How it Really Works'] as const

function renderArticle(slug: string) {
  const rootRoute = createRootRoute({ component: Outlet })
  const articleRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/library/articles/$slug',
    component: ArticlePage,
  })
  const tagsRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/library/tags',
    validateSearch: (search: Record<string, unknown>): { tag?: LibraryTagId } => {
      const tagFromSearch = search.tag
      if (typeof tagFromSearch !== 'string' || !isLibraryTagId(tagFromSearch)) return {}
      return { tag: tagFromSearch }
    },
    component: () => <div>Tags</div>,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([articleRoute, tagsRoute]),
    history: createMemoryHistory({ initialEntries: [`/library/articles/${slug}`] }),
  })
  return render(<RouterProvider router={router} />)
}

function cardForHeading(heading: HTMLElement): HTMLElement {
  const card = heading.closest('[data-slot="design-card"]')
  if (!(card instanceof HTMLElement)) throw new Error('Heading is not inside a design card')
  return card
}

describe('ArticlePage', () => {
  it('shows the title as h1 and each standard section in its own card', async () => {
    renderArticle('what-is-a-wallet')

    expect(
      await screen.findByRole('heading', { level: 1, name: 'What is a wallet' }),
    ).toBeInTheDocument()

    const sectionCards = SECTION_TITLES.map((title) =>
      cardForHeading(screen.getByRole('heading', { level: 2, name: title })),
    )
    expect(new Set(sectionCards).size).toBe(SECTION_TITLES.length)

    for (const card of sectionCards) {
      expect(card.parentElement?.closest('[data-slot="design-card"]')).toBeNull()
    }
  })
})
