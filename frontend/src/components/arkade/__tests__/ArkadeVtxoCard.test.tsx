import { describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { ArkadeVtxoCard } from '@/components/arkade/ArkadeVtxoCard'
import {
  ARKADE_VTXO_CLASSIFICATIONS,
  getArkadeVtxoClassificationLabel,
} from '@/lib/arkade/arkade-vtxo-viewer-display'
import { renderWithProviders } from '@/test-utils/test-providers'
import type { ArkadeVtxoRowBase } from '@/workers/arkade-api'

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
  },
}))

const sampleRow: ArkadeVtxoRowBase = {
  id: 'abcd1234efgh5678:0',
  amountSats: 42_000,
  createdAt: 1_700_000_000,
  expiresAt: 1_800_000_000,
  classification: 'confirmed',
  isPreconfirmed: false,
  isRecoverable: true,
  isUnrolled: false,
  isSwept: false,
  isSpent: false,
  isUnilateralExitPrepared: false,
}

describe('ArkadeVtxoCard', () => {
  it('ArkadeVtxoCard_renders_three_lines', () => {
    renderWithProviders(<ArkadeVtxoCard row={sampleRow} />)

    expect(screen.getByText('Confirmed')).toBeInTheDocument()
    expect(screen.getByText('Created')).toBeInTheDocument()
    expect(screen.getByText('Expires')).toBeInTheDocument()
    expect(screen.getByTestId('arkade-vtxo-amount-abcd1234efgh5678:0')).toBeInTheDocument()
  })

  it('ArkadeVtxoCard_true_flags_only_as_chips', () => {
    renderWithProviders(<ArkadeVtxoCard row={sampleRow} />)

    expect(screen.getByText('recoverable')).toBeInTheDocument()
    expect(screen.queryByText('preconfirmed')).not.toBeInTheDocument()
    expect(screen.queryByText('unrolled')).not.toBeInTheDocument()
    expect(screen.queryByText('swept')).not.toBeInTheDocument()
    expect(screen.queryByText('spent')).not.toBeInTheDocument()
  })

  it('ArkadeVtxoCard_hides_unilateral_exit_phase_when_idle', () => {
    renderWithProviders(<ArkadeVtxoCard row={sampleRow} />)

    expect(
      screen.queryByTestId(`arkade-vtxo-unilateral-exit-phase-${sampleRow.id}`),
    ).not.toBeInTheDocument()
    expect(screen.queryByText(/Emergency exit phase:/)).not.toBeInTheDocument()
  })

  it('ArkadeVtxoCard_shows_unilateral_exit_phase_on_last_line', () => {
    renderWithProviders(
      <ArkadeVtxoCard row={sampleRow} unilateralExitPhase="unrolled" />,
    )

    expect(
      screen.getByTestId(`arkade-vtxo-unilateral-exit-phase-${sampleRow.id}`),
    ).toHaveTextContent('Emergency exit phase: waiting for timelock')
  })

  it('ArkadeVtxoCard_hides_unilateral_exit_prepared_chip', () => {
    renderWithProviders(
      <ArkadeVtxoCard
        row={{
          ...sampleRow,
          isRecoverable: false,
          isUnilateralExitPrepared: true,
        }}
      />,
    )

    expect(screen.queryByText('unilateral exit prepared')).not.toBeInTheDocument()
    expect(document.querySelector('.lucide-door-open')).not.toBeInTheDocument()
  })

  it('shows every classification', () => {
    for (const classification of ARKADE_VTXO_CLASSIFICATIONS) {
      const { unmount } = renderWithProviders(
        <ArkadeVtxoCard row={{ ...sampleRow, id: classification, classification }} />,
      )
      expect(screen.getByText(getArkadeVtxoClassificationLabel(classification))).toBeInTheDocument()
      unmount()
    }
  })

  it('copies vtxo id on tap', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.assign(navigator, {
      clipboard: { writeText },
    })

    renderWithProviders(<ArkadeVtxoCard row={sampleRow} />)
    fireEvent.click(screen.getByRole('button', { name: /copy vtxo id/i }))

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(sampleRow.id)
    })
  })
})
