import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { Coins } from 'lucide-react'
import { toast } from 'sonner'

import { DesignTag } from '@/components/design/DesignTag'
import { DesignVtxoCard } from '@/components/design/DesignVtxoCard'
import { renderWithProviders } from '@/test-utils/test-providers'

vi.mock('sonner', () => ({
  toast: { success: vi.fn() },
}))

const designTokensPath = resolve(dirname(fileURLToPath(import.meta.url)), '../../../design-tokens.css')
const designTokens = readFileSync(designTokensPath, 'utf8')

const vtxoId = '95924abc24aef000:0'

describe('DesignVtxoCard', () => {
  it('renders the amount, status, id, and expiry, and omits empty slots', () => {
    renderWithProviders(
      <DesignVtxoCard
        testId="vtxo-card"
        amountSats={123_456_789}
        statusIcon={<Coins aria-hidden />}
        statusLabel="Confirmed"
        vtxoId={vtxoId}
        expiresLabel="2026-12-05 11:11"
      />,
    )

    const card = screen.getByTestId('vtxo-card')
    expect(card).toHaveAttribute('data-slot', 'design-vtxo-card')
    expect(card.className).toContain('rounded-[24px]')
    expect(card.className).toContain('gap-2')
    expect(card.className).toContain('px-6')
    expect(card.className).toContain('py-3')
    expect(screen.getByText('Confirmed')).toBeInTheDocument()
    expect(screen.getByText('ID')).toBeInTheDocument()
    expect(screen.getByText('Expires')).toBeInTheDocument()
    expect(screen.getByText('2026-12-05 11:11')).toBeInTheDocument()
    expect(screen.queryByText('Created')).not.toBeInTheDocument()
    expect(screen.queryByText('Emergency exit phase:')).not.toBeInTheDocument()
    expect(document.querySelector('.lucide-bitcoin')).toBeInTheDocument()
    expect(document.querySelector('.lucide-coins')).toBeInTheDocument()
  })

  it('shows tags, created, the lock line, and the emergency exit phase when they are set', () => {
    renderWithProviders(
      <DesignVtxoCard
        testId="vtxo-card"
        amountSats={1_000}
        statusIcon={<Coins aria-hidden />}
        statusLabel="Finalized"
        tags={<DesignTag interactive={false}>spent</DesignTag>}
        vtxoId={vtxoId}
        createdAtLabel="2026-11-28 11:30"
        expiresLabel="2026-12-05 11:11"
        lockLine="Locked for Offboard"
        lockLineTestId="lock-line"
        emergencyExitPhaseLine="Emergency exit phase: waiting for first confirmation"
        emergencyExitPhaseTitle="abcdef"
        emergencyExitTestId="exit-phase"
      />,
    )

    expect(screen.getByText('spent')).toBeInTheDocument()
    expect(screen.getByText('Created')).toBeInTheDocument()
    expect(screen.getByText('2026-11-28 11:30')).toBeInTheDocument()
    expect(screen.getByTestId('lock-line')).toHaveTextContent('Locked for Offboard')
    const exitPhase = screen.getByTestId('exit-phase')
    expect(exitPhase).toHaveTextContent('Emergency exit phase: waiting for first confirmation')
    expect(exitPhase).toHaveAttribute('title', 'abcdef')
    expect(document.querySelector('.lucide-helicopter')).toBeInTheDocument()
  })

  it('copies the full vtxo id from the copy button', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.assign(navigator, { clipboard: { writeText } })

    renderWithProviders(
      <DesignVtxoCard
        amountSats={1}
        statusIcon={<Coins aria-hidden />}
        statusLabel="Confirmed"
        vtxoId={vtxoId}
        expiresLabel="2026-12-05 11:11"
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: `Copy VTXO id ${vtxoId}` }))

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(vtxoId)
    })
    expect(toast.success).toHaveBeenCalledWith('VTXO id copied')
  })

  it('uses the elevation 1 fill and shadow stack', () => {
    const cardRulesStart = designTokens.indexOf('[data-slot="design-vtxo-card"]')
    const cardRules = designTokens.slice(cardRulesStart, cardRulesStart + 500)
    expect(cardRules).toContain('--design-elevation-1')
    expect(cardRules).toContain('0 1px 3px 1px rgb(0 0 0 / 0.15)')
    expect(cardRules).toContain('0 3px 8px 0 rgb(0 0 0 / 0.25)')
    expect(cardRules).toContain('inset 0 4px 7px 0 rgb(245 244 246 / 0.08)')
  })
})
