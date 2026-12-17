import { format } from 'date-fns'
import { describe, expect, it, vi } from 'vitest'
import { BITCOIN_MAINNET_AVERAGE_BLOCK_SECONDS } from '@/lib/bark/bark-vtxo-expiry'
import { screen } from '@testing-library/react'
import { BarkVtxoCard } from '@/components/bark/BarkVtxoCard'
import { getBarkVtxoStateLabel } from '@/lib/bark/bark-vtxo-viewer-display'
import { renderWithProviders } from '@/test-utils/test-providers'
import { BARK_VTXO_STATES, type BarkPendingAction, type BarkVtxoRow } from '@/workers/bark-api'

vi.mock('sonner', () => ({
  toast: { success: vi.fn() },
}))

const createdAtUnixSeconds = 1_700_000_000

function sampleRow(overrides: Partial<BarkVtxoRow> = {}): BarkVtxoRow {
  return {
    id: 'abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789:0',
    amountSats: 42_000,
    expiryHeight: 250_000,
    state: 'spendable',
    lockHolder: null,
    registered: false,
    createdAtUnixSeconds,
    ...overrides,
  }
}

describe('BarkVtxoCard', () => {
  const now = new Date('2026-10-02T06:00:00.000Z')
  const tipHeight = 240_000

  it('BARK-VTX-03 shows amount, state, and an approximate expiry', () => {
    const row = sampleRow()
    renderWithProviders(
      <BarkVtxoCard row={row} tipHeight={tipHeight} networkMode="mainnet" now={now} />,
    )

    const blocksRemaining = row.expiryHeight - tipHeight
    const approximateExpiry = new Date(
      now.getTime() + blocksRemaining * BITCOIN_MAINNET_AVERAGE_BLOCK_SECONDS * 1000,
    )
    const expiry = screen.getByTestId(`bark-vtxo-expiry-${row.id}`)

    expect(screen.getByTestId(`bark-vtxo-card-${row.id}`)).toBeInTheDocument()
    expect(screen.getByTestId(`bark-vtxo-amount-${row.id}`)).toBeInTheDocument()
    expect(screen.getByText('Spendable')).toBeInTheDocument()
    expect(screen.getByText('Created')).toBeInTheDocument()
    expect(
      screen.getByText(format(new Date(createdAtUnixSeconds * 1000), 'yyyy-MM-dd HH:mm')),
    ).toBeInTheDocument()
    expect(expiry).toHaveTextContent(`~ ${format(approximateExpiry, 'yyyy-MM-dd HH:mm')}`)
    expect(expiry).not.toHaveTextContent('Expires in')
    expect(expiry).not.toHaveTextContent('blocks')
    expect(expiry).not.toHaveTextContent('About')
    expect(expiry).not.toHaveTextContent('Expiry height')
    expect(expiry).not.toHaveTextContent(String(row.expiryHeight))
    expect(screen.queryByTestId(`bark-vtxo-lock-holder-${row.id}`)).not.toBeInTheDocument()
    expect(screen.queryByTestId(`bark-vtxo-registered-${row.id}`)).not.toBeInTheDocument()
    expect(screen.queryByTestId(`bark-vtxo-exit-phase-${row.id}`)).not.toBeInTheDocument()
  })

  it('BARK-VTX-03 omits Created when the producing movement is unknown', () => {
    const row = sampleRow({ id: 'unknown-created:0', createdAtUnixSeconds: null })
    renderWithProviders(
      <BarkVtxoCard row={row} tipHeight={tipHeight} networkMode="mainnet" now={now} />,
    )

    expect(screen.queryByText('Created')).not.toBeInTheDocument()
  })

  it('BARK-VTX-10 shows the emergency exit phase on the last line', () => {
    const row = sampleRow({ id: 'exit:1' })
    renderWithProviders(
      <BarkVtxoCard
        row={row}
        tipHeight={tipHeight}
        networkMode="signet"
        now={now}
        emergencyExitPhaseLine="Emergency exit phase: started"
      />,
    )

    expect(screen.getByTestId('bark-vtxo-exit-phase-exit:1')).toHaveTextContent(
      'Emergency exit phase: started',
    )
  })

  it('BARK-VTX-03 names a locked exit instead of the action id', () => {
    const actionId = '20fb503685add1f2fe5af4056979dc98'
    const locked = sampleRow({
      id: 'locked:1',
      state: 'locked',
      lockHolder: { kind: 'action', id: actionId },
      registered: true,
    })
    const pendingExit: BarkPendingAction = {
      id: actionId,
      kind: 'offboard',
      title: 'Offboard',
      status: 'Waiting for the offboard transaction to confirm.',
      amountSats: 10_000,
      feeSats: 50_815,
      destination: 'tb1qcurrentaddressxxxxxxxx',
      txid: 'aa'.repeat(32),
      error: null,
    }
    renderWithProviders(
      <BarkVtxoCard
        row={locked}
        tipHeight={tipHeight}
        networkMode="signet"
        now={now}
        pendingActions={[pendingExit]}
      />,
    )

    const lockLine = screen.getByTestId('bark-vtxo-lock-holder-locked:1')
    expect(lockLine).toHaveTextContent(
      'Locked for Offboard to tb1qcurr...xxxxxxxx, waiting for confirmation',
    )
    expect(lockLine).not.toHaveTextContent(actionId)
    expect(screen.getByTestId('bark-vtxo-registered-locked:1')).toHaveTextContent('Registered')
  })

  it('BARK-VTX-03 says Locked when the holder id does not match an action or movement', () => {
    const locked = sampleRow({
      id: 'locked:2',
      state: 'locked',
      lockHolder: { kind: 'action', id: 'unknown-action' },
    })
    renderWithProviders(
      <BarkVtxoCard row={locked} tipHeight={tipHeight} networkMode="signet" now={now} />,
    )

    const lockLine = screen.getByTestId('bark-vtxo-lock-holder-locked:2')
    expect(lockLine).toHaveTextContent('Locked')
    expect(lockLine).not.toHaveTextContent('unknown-action')
  })

  it('shows every Bark state', () => {
    const iconClassByState = {
      spendable: 'lucide-coins',
      locked: 'lucide-lock',
      spent: 'lucide-banknote-x',
      exited: 'lucide-square-arrow-right-exit',
    } as const

    for (const state of BARK_VTXO_STATES) {
      const { unmount } = renderWithProviders(
        <BarkVtxoCard
          row={sampleRow({ id: state, state })}
          tipHeight={tipHeight}
          networkMode="signet"
          now={now}
        />,
      )
      const card = screen.getByTestId(`bark-vtxo-card-${state}`)
      expect(card).toHaveTextContent(getBarkVtxoStateLabel(state))
      expect(card.querySelector(`.${iconClassByState[state]}`)).toBeInTheDocument()
      unmount()
    }
  })
})
