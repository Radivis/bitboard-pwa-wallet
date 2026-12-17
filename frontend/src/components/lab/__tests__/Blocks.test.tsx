import { describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router'
import { renderWithProviders } from '@/test-utils/test-providers'
import { LabBlocksCard } from '@/components/lab/Blocks'
import { LabOwnerType } from '@/lib/lab/lab-owner-type'

function renderMineCard(mineCount: string) {
  const rootRoute = createRootRoute({ component: Outlet })
  const mineRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    component: () => (
      <LabBlocksCard
        blockCount={3}
        mineCount={mineCount}
        setMineCount={vi.fn()}
        ownerType={LabOwnerType.LabEntity}
        setOwnerType={vi.fn()}
        entities={[]}
        selectedLabEntityId={null}
        setSelectedLabEntityId={vi.fn()}
        mining={false}
        onMine={vi.fn()}
        walletStatus="none"
        currentAddress={null}
        activeWallet={undefined}
      />
    ),
  })
  const controlRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/lab/control',
    component: () => null,
  })
  const templateRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/lab/block/current',
    component: () => null,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([mineRoute, controlRoute, templateRoute]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  return renderWithProviders(<RouterProvider router={router} />)
}

describe('LabBlocksCard', () => {
  it('labels a single block as Mine block', async () => {
    renderMineCard('1')

    expect(await screen.findByRole('button', { name: 'Mine block' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Mine blocks' })).not.toBeInTheDocument()
  })

  it('labels several blocks as Mine blocks', async () => {
    renderMineCard('4')

    expect(await screen.findByRole('button', { name: 'Mine blocks' })).toBeInTheDocument()
  })
})
