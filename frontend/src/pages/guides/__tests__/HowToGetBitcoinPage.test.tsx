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
import { HowToGetBitcoinPage } from '@/pages/guides/HowToGetBitcoinPage'

function cardFor(title: string) {
  const card = screen.getByText(title).closest('[data-slot="design-card"]')
  expect(card).not.toBeNull()
  return card as HTMLElement
}

function renderHowToGetBitcoin() {
  const rootRoute = createRootRoute({ component: Outlet })
  const pageRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/guides/how-to-get-bitcoin',
    component: HowToGetBitcoinPage,
  })
  const exchangesRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/guides/how-to-get-bitcoin/exchanges',
    component: () => <div>Exchanges</div>,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([pageRoute, exchangesRoute]),
    history: createMemoryHistory({ initialEntries: ['/guides/how-to-get-bitcoin'] }),
  })
  return render(<RouterProvider router={router} />)
}

describe('HowToGetBitcoinPage', () => {
  it('groups the five ways to get Bitcoin and links only Exchanges', async () => {
    renderHowToGetBitcoin()

    const heading = await screen.findByRole('heading', { name: 'How to get Bitcoin' })
    expect(heading.querySelector('.lucide-bitcoin')).toBeInTheDocument()
    expect(screen.getByText('From easiest to hardest')).toBeInTheDocument()

    const kycCard = cardFor('Typically requiring KYC procedures')
    const exchangesLink = within(kycCard).getByRole('link', { name: 'Exchanges' })
    expect(exchangesLink).toHaveAttribute('href', '/guides/how-to-get-bitcoin/exchanges')
    expect(exchangesLink.querySelector('.lucide-arrow-left-right')).toBeInTheDocument()
    expect(within(kycCard).getByRole('button', { name: 'Apps' })).toBeDisabled()
    expect(within(kycCard).getByRole('button', { name: 'Apps' }).querySelector('.lucide-tablet-smartphone')).toBeInTheDocument()
    expect(kycCard).toHaveClass('max-w-[368px]')

    const locationCard = cardFor('Depending on your location')
    expect(within(locationCard).getByRole('button', { name: 'People' })).toBeDisabled()
    expect(within(locationCard).getByRole('button', { name: 'People' }).querySelector('.lucide-user-round-exclamation-point')).toBeInTheDocument()
    expect(within(locationCard).getByRole('button', { name: 'Bitcoin ATMs' })).toBeDisabled()
    expect(within(locationCard).getByRole('button', { name: 'Bitcoin ATMs' }).querySelector('.lucide-banknote')).toBeInTheDocument()
    expect(locationCard).toHaveClass('max-w-[368px]')

    const miningCard = cardFor('For truly dedicated people')
    const miningButton = within(miningCard).getByRole('button', { name: 'Mining' })
    expect(miningButton).toBeDisabled()
    expect(miningButton).toHaveAttribute('data-type', 'tertiary')
    expect(miningButton.querySelector('.lucide-pickaxe')).toBeInTheDocument()
    expect(miningCard).toHaveClass('max-w-[368px]')

    expect(screen.getAllByRole('link')).toHaveLength(1)
  })
})
