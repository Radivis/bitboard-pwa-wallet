import { afterEach, describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router'
import { MoveToBitcoinCodexGuideStepPage } from '@/pages/guides/MoveToBitcoinCodexGuideStepPage'
import {
  BITCOIN_CODEX_APP_ORIGIN,
  MOVE_TO_BITCOIN_CODEX_GUIDE_STEPS,
  MOVE_TO_BITCOIN_CODEX_NEAR_ZERO_PARAGRAPH,
  moveToBitcoinCodexGuideParagraphText,
} from '@/pages/guides/move-to-bitcoin-codex-guide'
import { GUIDE_STEP_NAV_ID } from '@/pages/guides/GuideStepNavChrome'
import { useNearZeroSecurityStore } from '@/stores/nearZeroSecurityStore'

const NEAR_ZERO_PARAGRAPH_TEXT = moveToBitcoinCodexGuideParagraphText(
  MOVE_TO_BITCOIN_CODEX_NEAR_ZERO_PARAGRAPH,
)

function paragraphWithText(text: string) {
  return screen.getByText((_, element) => element?.tagName === 'P' && element.textContent === text)
}

function renderMoveGuideStep(step: number) {
  const rootRoute = createRootRoute({ component: Outlet })
  const stepRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/guides/move-to-bitcoin-codex-com/$step',
    component: () => <MoveToBitcoinCodexGuideStepPage step={step} />,
  })
  const securityRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/settings/security',
    validateSearch: (search: Record<string, unknown>): { section?: 'data-backups' } => {
      if (search.section === 'data-backups') return { section: 'data-backups' }
      return {}
    },
    component: () => <div>Security</div>,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([stepRoute, securityRoute]),
    history: createMemoryHistory({
      initialEntries: [`/guides/move-to-bitcoin-codex-com/${step}`],
    }),
  })
  return render(<RouterProvider router={router} />)
}

describe('MoveToBitcoinCodexGuideStepPage', () => {
  afterEach(() => {
    useNearZeroSecurityStore.setState({ active: false })
  })

  it('explains why the move is necessary before export, without a comic', async () => {
    renderMoveGuideStep(1)

    expect(
      await screen.findByRole('heading', { name: 'Move to bitcoin-codex.com' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'Move to bitcoin-codex.com' }).querySelector(
        '.lucide-house-arrow-right',
      ),
    ).toBeInTheDocument()
    expect(screen.getByText('Step 1/4')).toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: 'Step 1 of 4' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Why this move is necessary' })).toBeInTheDocument()
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
    expect(
      screen.queryByText((_, element) => {
        return element?.tagName === 'P' && element.textContent === NEAR_ZERO_PARAGRAPH_TEXT
      }),
    ).not.toBeInTheDocument()

    for (const paragraph of MOVE_TO_BITCOIN_CODEX_GUIDE_STEPS[0].paragraphs) {
      expect(paragraphWithText(moveToBitcoinCodexGuideParagraphText(paragraph))).toBeInTheDocument()
    }
    expect(screen.queryByRole('link', { name: 'Settings → Security' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: BITCOIN_CODEX_APP_ORIGIN })).not.toBeInTheDocument()

    expect(screen.getByRole('link', { name: 'Next step' })).toHaveAttribute(
      'href',
      '/guides/move-to-bitcoin-codex-com/2',
    )
    expect(screen.getByRole('link', { name: 'Last step' })).toHaveAttribute(
      'href',
      '/guides/move-to-bitcoin-codex-com/4',
    )
    expect(screen.queryByRole('link', { name: 'Previous step' })).not.toBeInTheDocument()
  })

  it('tells a near-zero user to set an app password on the export step only', async () => {
    useNearZeroSecurityStore.setState({ active: true })
    const { unmount } = renderMoveGuideStep(2)

    expect(await screen.findByRole('heading', { name: 'Export the wallet' })).toBeInTheDocument()
    expect(await screen.findByText((_, element) => {
      return element?.tagName === 'P' && element.textContent === NEAR_ZERO_PARAGRAPH_TEXT
    })).toBeInTheDocument()
    const securityLinks = screen.getAllByRole('link', { name: 'Settings → Security' })
    expect(securityLinks.map((link) => link.getAttribute('href'))).toEqual([
      '/settings/security',
      '/settings/security?section=data-backups',
    ])
    unmount()

    renderMoveGuideStep(1)
    expect(await screen.findByRole('heading', { name: 'Why this move is necessary' })).toBeInTheDocument()
    expect(
      screen.queryByText((_, element) => {
        return element?.tagName === 'P' && element.textContent === NEAR_ZERO_PARAGRAPH_TEXT
      }),
    ).not.toBeInTheDocument()
  })

  it('links the new app on the import and follow-up steps and has no comic', async () => {
    const stepsThatOpenTheNewApp = MOVE_TO_BITCOIN_CODEX_GUIDE_STEPS.filter((entry) =>
      entry.paragraphs.some((paragraph) => paragraph.link?.destination === 'app-origin'),
    )
    for (const content of stepsThatOpenTheNewApp) {
      const { unmount } = renderMoveGuideStep(content.step)
      expect(await screen.findByRole('heading', { name: content.title })).toBeInTheDocument()
      expect(screen.getByText(`Step ${content.step}/4`)).toBeInTheDocument()
      for (const paragraph of content.paragraphs) {
        expect(paragraphWithText(moveToBitcoinCodexGuideParagraphText(paragraph))).toBeInTheDocument()
      }
      const appLink = screen.getByRole('link', { name: BITCOIN_CODEX_APP_ORIGIN })
      expect(appLink).toHaveAttribute('href', BITCOIN_CODEX_APP_ORIGIN)
      expect(appLink).toHaveAttribute('target', '_blank')
      expect(appLink).toHaveAttribute('rel', 'noopener noreferrer')
      expect(screen.queryByRole('link', { name: 'https://bitcoin-codex.com' })).not.toBeInTheDocument()
      expect(screen.queryByRole('img')).not.toBeInTheDocument()
      unmount()
    }
  })

  it('offers first and previous on the last step and hides the nav stepper', async () => {
    const user = userEvent.setup()
    renderMoveGuideStep(4)

    expect(await screen.findByRole('heading', { name: 'Use the new address' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'First step' })).toHaveAttribute(
      'href',
      '/guides/move-to-bitcoin-codex-com/1',
    )
    expect(screen.getByRole('link', { name: 'Previous step' })).toHaveAttribute(
      'href',
      '/guides/move-to-bitcoin-codex-com/3',
    )
    expect(screen.queryByRole('link', { name: 'Next step' })).not.toBeInTheDocument()

    const stepNav = document.getElementById(GUIDE_STEP_NAV_ID)
    expect(stepNav).not.toBeNull()
    const hideButton = screen.getByRole('button', { name: 'Hide navigation' })
    expect(within(stepNav as HTMLElement).getByRole('link', { name: 'First step' })).toBeInTheDocument()

    await user.click(hideButton)
    expect(stepNav).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByRole('button', { name: 'Show navigation' })).toBeInTheDocument()
  })
})
