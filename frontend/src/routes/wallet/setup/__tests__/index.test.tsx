import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'

const walletsState = vi.hoisted(() => ({
  wallets: undefined as { walletId: number }[] | undefined,
}))

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
  }
})

vi.mock('@/db/hooks', () => ({
  useWallets: () => ({ data: walletsState.wallets }),
}))

vi.mock('@/components/infomode/InfomodeWrapper', () => ({
  InfomodeWrapper: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}))

import { SetupWelcomePage } from '@/pages/setup/SetupWelcomePage'

describe('SetupWelcomePage', () => {
  beforeEach(() => {
    walletsState.wallets = undefined
  })

  it('uses a screen heading and the first-wallet description when no wallet exists', () => {
    walletsState.wallets = []
    render(<SetupWelcomePage />)

    const heading = screen.getByRole('heading', { name: 'Wallet setup' })
    expect(heading.className).toContain('design-type-screen-heading')
    expect(screen.getByText('Create your first Bitcoin Codex wallet.')).toBeInTheDocument()
    expect(screen.queryByText('Add another Bitcoin Codex wallet.')).not.toBeInTheDocument()
    expect(document.querySelector('[data-slot="design-app-logo"]')).toBeNull()
    expect(screen.queryByRole('link', { name: 'Settings' })).not.toBeInTheDocument()
    const cards = document.querySelectorAll('[data-slot="design-card"]')
    expect(cards).toHaveLength(2)
    for (const card of cards) {
      expect(card).toHaveClass('max-w-[368px]')
    }
  })

  it('describes adding another wallet when one already exists', () => {
    walletsState.wallets = [{ walletId: 1 }]
    render(<SetupWelcomePage />)

    expect(screen.getByRole('heading', { name: 'Wallet setup' })).toBeInTheDocument()
    expect(screen.getByText('Add another Bitcoin Codex wallet.')).toBeInTheDocument()
    expect(screen.queryByText('Create your first Bitcoin Codex wallet.')).not.toBeInTheDocument()
  })

  it('keeps the description hidden until the wallet list has loaded', () => {
    render(<SetupWelcomePage />)

    expect(screen.getByRole('heading', { name: 'Wallet setup' })).toBeInTheDocument()
    expect(screen.queryByText('Create your first Bitcoin Codex wallet.')).not.toBeInTheDocument()
    expect(screen.queryByText('Add another Bitcoin Codex wallet.')).not.toBeInTheDocument()
  })
})
