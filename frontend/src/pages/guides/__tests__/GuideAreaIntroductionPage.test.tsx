import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router'
import { SqliteStorageUnavailableBanner } from '@/components/SqliteStorageUnavailableBanner'
import { GuideAreaIntroductionPage } from '@/pages/guides/GuideAreaIntroductionPage'
import { GUIDE_AREA_INTRODUCTIONS } from '@/pages/guides/guide-area-introductions'
import { initialSqliteStorageAvailability } from '@/stores/sqliteStorageAvailability'
import { useSqliteStorageAvailabilityStore } from '@/stores/sqliteStorageAvailabilityStore'

const completeGuide = vi.hoisted(() => vi.fn(async () => '2026-01-01T00:00:00.000Z'))

const walletDatabaseFileExists = vi.hoisted(() => vi.fn(async () => true))

vi.mock('@/db/hooks', () => ({
  useCompleteGuide: () => ({
    mutateAsync: completeGuide,
    isPending: false,
  }),
}))

vi.mock('@/db/opfs/opfs-root-file', () => ({
  opfsRootFileExists: (fileName: string) => walletDatabaseFileExists(fileName),
}))

function renderGuidesIntroduction() {
  const introduction = GUIDE_AREA_INTRODUCTIONS.guides
  const rootRoute = createRootRoute({
    component: () => (
      <>
        <SqliteStorageUnavailableBanner />
        <Outlet />
      </>
    ),
  })
  const pageRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/guides/introduction/guides',
    component: () => (
      <GuideAreaIntroductionPage title={introduction.title} paragraphs={introduction.paragraphs} />
    ),
  })
  const backRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/guides/introduction',
    component: () => <div>Introduction</div>,
  })
  const startRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    component: () => <div>Start</div>,
  })
  const securityRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/settings/security',
    component: () => <div>Security</div>,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([pageRoute, backRoute, startRoute, securityRoute]),
    history: createMemoryHistory({ initialEntries: ['/guides/introduction/guides'] }),
  })
  return render(<RouterProvider router={router} />)
}

function renderAreaIntroduction(
  introduction: (typeof GUIDE_AREA_INTRODUCTIONS)[keyof typeof GUIDE_AREA_INTRODUCTIONS],
) {
  const rootRoute = createRootRoute({ component: Outlet })
  const pageRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/guides/introduction/area',
    component: () => (
      <GuideAreaIntroductionPage title={introduction.title} paragraphs={introduction.paragraphs} />
    ),
  })
  const backRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/guides/introduction',
    component: () => <div>Introduction</div>,
  })
  const startRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    component: () => <div>Start</div>,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([pageRoute, backRoute, startRoute]),
    history: createMemoryHistory({ initialEntries: ['/guides/introduction/area'] }),
  })
  return render(<RouterProvider router={router} />)
}

describe('GuideAreaIntroductionPage', () => {
  beforeEach(() => {
    completeGuide.mockReset()
    completeGuide.mockResolvedValue('2026-01-01T00:00:00.000Z')
    walletDatabaseFileExists.mockReset()
    walletDatabaseFileExists.mockResolvedValue(true)
    useSqliteStorageAvailabilityStore.setState({
      availability: initialSqliteStorageAvailability,
    })
  })

  it('returns to the introduction or to Start', async () => {
    const user = userEvent.setup()
    renderGuidesIntroduction()

    expect(await screen.findByRole('heading', { name: 'Bitcoin Codex Guides' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back' })).toHaveAttribute('href', '/guides/introduction')

    await user.click(screen.getByRole('button', { name: 'Let’s go to the actual app' }))

    expect(completeGuide).toHaveBeenCalledWith('introduction')
    expect(await screen.findByText('Start')).toBeInTheDocument()
  })

  it('stays on the page and points to Delete all app data when the save fails', async () => {
    const user = userEvent.setup()
    completeGuide.mockRejectedValueOnce(new Error('sqlite failure'))
    renderGuidesIntroduction()

    await user.click(await screen.findByRole('button', { name: 'Let’s go to the actual app' }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Unable to read from wallet database in OPFS')
    expect(alert).toHaveTextContent('Delete all app data')
    expect(alert).toHaveTextContent('Restoring a wallet after that requires its seed phrase.')
    expect(screen.getByRole('link', { name: 'Open Security settings' })).toHaveAttribute(
      'href',
      '/settings/security',
    )
    expect(screen.queryByText('Start')).not.toBeInTheDocument()
  })

  it('renders each area introduction as separate paragraphs', async () => {
    for (const introduction of Object.values(GUIDE_AREA_INTRODUCTIONS)) {
      const { unmount } = renderAreaIntroduction(introduction)
      expect(await screen.findByRole('heading', { name: introduction.title })).toBeInTheDocument()
      const renderedParagraphs = introduction.paragraphs.map((paragraph) =>
        screen.getByText(paragraph),
      )
      expect(new Set(renderedParagraphs).size).toBe(introduction.paragraphs.length)
      unmount()
    }
  })
})
