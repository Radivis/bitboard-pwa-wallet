import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router'
import { InfomodeProvider } from '@/components/infomode/InfomodeProvider'
import { GuidesIntroductionPage } from '@/pages/guides/GuidesIntroductionPage'
import { INTRODUCTION_AREAS } from '@/pages/guides/introduction-areas'

const DRAWER_ICON_CLASS_NAME = {
  Guides: 'lucide-signpost',
  Library: 'lucide-book-open',
  Lab: 'lucide-flask-conical',
  Wallet: 'lucide-wallet',
  Settings: 'lucide-settings',
} as const

function renderGuidesIntroduction() {
  const rootRoute = createRootRoute({
    component: () => (
      <InfomodeProvider>
        <Outlet />
      </InfomodeProvider>
    ),
  })
  const pageRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/guides/introduction',
    component: GuidesIntroductionPage,
  })
  const areaRoutes = INTRODUCTION_AREAS.map((area) =>
    createRoute({
      getParentRoute: () => rootRoute,
      path: area.to,
      component: () => <div>{area.title}</div>,
    }),
  )
  const router = createRouter({
    routeTree: rootRoute.addChildren([pageRoute, ...areaRoutes]),
    history: createMemoryHistory({ initialEntries: ['/guides/introduction'] }),
  })
  return render(<RouterProvider router={router} />)
}

describe('GuidesIntroductionPage', () => {
  it('caps each area card at 368px and uses the navigation drawer icons', async () => {
    renderGuidesIntroduction()

    expect(await screen.findByRole('heading', { name: 'Bitcoin Codex' })).toBeInTheDocument()

    for (const area of INTRODUCTION_AREAS) {
      const card = screen.getByText(area.title).closest('[data-slot="design-card"]')
      expect(card).not.toBeNull()
      expect(card).toHaveClass('max-w-[368px]')

      const link = within(card as HTMLElement).getByRole('link', { name: area.learnMoreLabel })
      expect(link).toHaveAttribute('href', area.to)
      expect(link.querySelector(`.${DRAWER_ICON_CLASS_NAME[area.title]}`)).toBeInTheDocument()
    }
  })
})
