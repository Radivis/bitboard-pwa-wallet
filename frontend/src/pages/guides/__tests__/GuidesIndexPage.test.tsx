import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router'
import { GuidesIndexPage } from '@/pages/guides/GuidesIndexPage'

function renderGuidesIndex(pageHostname?: string) {
  const rootRoute = createRootRoute({ component: Outlet })
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/guides',
    component:
      pageHostname === undefined
        ? GuidesIndexPage
        : () => <GuidesIndexPage pageHostname={pageHostname} />,
  })
  const destinations = [
    '/guides/how-to-get-bitcoin',
    '/guides/introduction',
    '/guides/move-to-bitcoin-codex-com',
  ].map((path) =>
    createRoute({
      getParentRoute: () => rootRoute,
      path,
      component: () => <div>{path}</div>,
    }),
  )
  const router = createRouter({
    routeTree: rootRoute.addChildren([indexRoute, ...destinations]),
    history: createMemoryHistory({ initialEntries: ['/guides'] }),
  })
  return render(<RouterProvider router={router} />)
}

describe('GuidesIndexPage', () => {
  it('links How to get Bitcoin and Introduction', async () => {
    renderGuidesIndex()

    expect(await screen.findByRole('heading', { name: 'Guides' })).toBeInTheDocument()
    expect(screen.getByText('Practical step by step instructions')).toBeInTheDocument()
    const moveGuideLink = screen.getByRole('link', { name: /Move to\s+bitcoin-codex\.com/ })
    expect(moveGuideLink).toHaveAttribute('href', '/guides/move-to-bitcoin-codex-com')
    expect(moveGuideLink.className).toContain('justify-center')
    expect(moveGuideLink.className).toContain('gap-2')
    expect(moveGuideLink.querySelector('span')?.className).toContain('text-center')
    expect(moveGuideLink.querySelector('span')?.className).not.toContain('whitespace-pre-line')
    expect(moveGuideLink.querySelector('.whitespace-nowrap')).toHaveTextContent('bitcoin-codex.com')
    expect(moveGuideLink.querySelector('.lucide-house-arrow-right')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'How to get Bitcoin' })).toHaveAttribute(
      'href',
      '/guides/how-to-get-bitcoin',
    )
    expect(screen.getByRole('link', { name: 'Introduction' })).toHaveAttribute(
      'href',
      '/guides/introduction',
    )
    const guideLinks = screen.getAllByRole('link')
    expect(guideLinks[guideLinks.length - 1]).toHaveAccessibleName(/Move to\s+bitcoin-codex\.com/)
    expect(screen.getByRole('navigation', { name: 'Guides' }).className).toContain('max-w-[648px]')
  })

  it('shows the move guide on the landing host and hides it on the new app host', async () => {
    const { unmount } = renderGuidesIndex('bitcoin-codex.com')
    expect(await screen.findByRole('link', { name: /Move to\s+bitcoin-codex\.com/ })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'How to get Bitcoin' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Introduction' })).toBeInTheDocument()
    unmount()

    renderGuidesIndex('app.bitcoin-codex.com')
    expect(await screen.findByRole('link', { name: 'How to get Bitcoin' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Introduction' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Move to\s+bitcoin-codex\.com/ })).not.toBeInTheDocument()
  })
})
