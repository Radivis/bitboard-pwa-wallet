import type { ReactNode } from 'react'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'

import { getArticle } from '@/lib/library/articles'

const OFFICIAL_ARKADE_DOCUMENTATION_HREF = 'https://docs.arkadeos.com/learn'

const ARKADE_ARTICLE_SLUGS = [
  'arkade-bitcoin-codex',
  'arkade-checkpoint-transactions',
  'arkade-exits-explained',
  'arkade-unilateral-exit-shared-leaf-vtxos',
  'arkade-vtxo-expiry',
  'boarding-to-arkade',
  'risks-of-arkade-unilateral-exits',
  'what-is-a-vtxo',
  'differences-between-vtxos-in-arkade-and-bark',
  'privacy-in-ark',
] as const

function renderArticleBody(body: ReactNode) {
  const rootRoute = createRootRoute({
    component: () => body,
  })
  const articleRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/library/articles/$slug',
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([articleRoute]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  return render(<RouterProvider router={router} />)
}

describe('Official Arkade documentation links', () => {
  it.each(ARKADE_ARTICLE_SLUGS)(
    '%s links to the official Arkade documentation',
    async (slug) => {
      const article = getArticle(slug)
      if (!article) throw new Error(`Missing library article ${slug}`)
      renderArticleBody(article.body)

      const link = await screen.findByRole('link', { name: 'Official Arkade documentation' })
      expect(link).toHaveAttribute('href', OFFICIAL_ARKADE_DOCUMENTATION_HREF)
    },
  )
})
