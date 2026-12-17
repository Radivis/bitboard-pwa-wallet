import { afterEach, describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { UnilateralExitNodeDetailCard } from '@/components/wallet/unilateral-exit/UnilateralExitNodeDetailCard'
import { renderWithProviders } from '@/test-utils/test-providers'
import { vtxoExitChildId, vtxoExitOutpointKey } from '@/lib/wallet/lifecycle/unilateral-exit/vtxo-exit-machine-types'
import type { ArkadeUnilateralExitTopology } from '@/workers/arkade-api'

const leafTxid = 'cc'
const NOW_MS = Date.parse('2026-09-11T00:00:00.000Z')
const NOW_SECONDS = Math.floor(NOW_MS / 1000)
const DAY_SECONDS = 86_400

function topologyWithExpiresAt(expiresAt: number): ArkadeUnilateralExitTopology {
  return {
    nodes: [
      { txid: 'aa', txType: 'commitment', spends: [] },
      { txid: 'bb', txType: 'tree', spends: ['aa'] },
      { txid: leafTxid, txType: 'ark', spends: ['bb'] },
    ],
    leafOutpoints: [{ txid: leafTxid, vout: 0 }],
    hostOutpoints: [
      {
        txid: leafTxid,
        vout: 0,
        amountSats: 25_000,
        isUnrolled: false,
        expiresAt,
      },
    ],
    exitBranchTxids: ['bb', leafTxid],
    commitmentTxids: ['aa'],
  }
}

const topology = topologyWithExpiresAt(2_000_000_000)

describe('UnilateralExitNodeDetailCard', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('node_detail_reads_phase_from_children', () => {
    renderWithProviders(
      <UnilateralExitNodeDetailCard
        topology={topology}
        focusedNodeId={leafTxid}
        nodeStatuses={[{ txid: leafTxid, confirmations: 6, status: 'confirmed' }]}
        selectedLeafOutpoints={[]}
        onToggleLeafTxGroup={vi.fn()}
        vtxoExitSnapshots={{
          [vtxoExitOutpointKey(leafTxid, 0)]: {
            childId: vtxoExitChildId(leafTxid, 0),
            txid: leafTxid,
            vout: 0,
            phase: 'unrolled',
            machineState: 'unrolled',
          },
        }}
      />,
    )

    expect(screen.getByTestId('unilateral-exit-vtxo-phase')).toHaveTextContent(
      'waiting for timelock',
    )
    expect(screen.getByTestId('unilateral-exit-node-detail')).not.toHaveTextContent(
      /waiting for host transaction broadcast/i,
    )
    expect(screen.getByTestId('unilateral-exit-node-detail')).not.toHaveTextContent(
      /waiting for first confirmation/i,
    )
    expect(screen.getByTestId('unilateral-exit-node-detail')).not.toHaveTextContent(
      /waiting for 6 confirmations/i,
    )
  })

  it('node_detail_shows_expires_in_days', () => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW_MS)

    renderWithProviders(
      <UnilateralExitNodeDetailCard
        topology={topologyWithExpiresAt(NOW_SECONDS + DAY_SECONDS * 5)}
        focusedNodeId={leafTxid}
        nodeStatuses={[{ txid: leafTxid, confirmations: 0, status: 'pending' }]}
        selectedLeafOutpoints={[]}
        onToggleLeafTxGroup={vi.fn()}
      />,
    )

    expect(screen.getByTestId('unilateral-exit-vtxo-expiry')).toHaveTextContent(
      'expires in 5 days',
    )
  })

  it('node_detail_shows_expired', () => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW_MS)

    renderWithProviders(
      <UnilateralExitNodeDetailCard
        topology={topologyWithExpiresAt(NOW_SECONDS - 1)}
        focusedNodeId={leafTxid}
        nodeStatuses={[{ txid: leafTxid, confirmations: 0, status: 'pending' }]}
        selectedLeafOutpoints={[]}
        onToggleLeafTxGroup={vi.fn()}
      />,
    )

    expect(screen.getByTestId('unilateral-exit-vtxo-expiry')).toHaveTextContent('expired')
  })

  it('node_detail_omits_expiry_when_expires_at_missing', () => {
    renderWithProviders(
      <UnilateralExitNodeDetailCard
        topology={topologyWithExpiresAt(0)}
        focusedNodeId={leafTxid}
        nodeStatuses={[{ txid: leafTxid, confirmations: 0, status: 'pending' }]}
        selectedLeafOutpoints={[]}
        onToggleLeafTxGroup={vi.fn()}
      />,
    )

    expect(screen.queryByTestId('unilateral-exit-vtxo-expiry')).not.toBeInTheDocument()
  })

  it('node_detail_shows_abbreviated_vtxo_id_and_yes_no_selection', async () => {
    const user = userEvent.setup()
    const txid = 'deadbeef'.repeat(8)
    const spendTxid = `0eeeaa0a${'ab'.repeat(25)}6c0f5b`
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    })

    renderWithProviders(
      <UnilateralExitNodeDetailCard
        topology={{
          nodes: [{ txid, txType: 'ark', spends: [spendTxid] }],
          leafOutpoints: [{ txid, vout: 0 }],
          hostOutpoints: [
            {
              txid,
              vout: 0,
              amountSats: 25_000,
              isUnrolled: false,
              expiresAt: 2_000_000_000,
            },
          ],
          exitBranchTxids: [txid],
          commitmentTxids: [],
        }}
        focusedNodeId={txid}
        nodeStatuses={[{ txid, confirmations: 0, status: 'pending' }]}
        selectedLeafOutpoints={[]}
        onToggleLeafTxGroup={vi.fn()}
      />,
    )

    expect(screen.getByText('deadbeef...deadbeef')).toBeInTheDocument()
    expect(screen.getByText('deadbeef...deadbeef:0')).toBeInTheDocument()
    expect(screen.getByTestId('unilateral-exit-node-detail')).not.toHaveTextContent(txid)
    expect(screen.queryByText(/Short id:/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'No' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Yes' })).toBeInTheDocument()

    const outpointCard = screen.getByTestId('unilateral-exit-vtxo-outpoint')
    expect(outpointCard).toHaveAttribute('data-slot', 'design-card')
    expect(outpointCard).toHaveAttribute('data-corner-size', 'small')
    expect(outpointCard).toHaveAttribute('data-elevation', '1')
    expect(outpointCard.className).toContain('rounded-[20px]')
    expect(outpointCard.className).toContain('bg-[var(--design-elevation-2)]')
    expect(outpointCard.className).toContain('shadow-[var(--design-card-shadow)]')

    const leafSelect = screen.getByTestId('unilateral-exit-leaf-select')
    expect(leafSelect.className).toContain('justify-center')
    expect(leafSelect.className).toContain('gap-4')
    expect(leafSelect.className).not.toContain('border')

    expect(screen.getByText('0eeeaa0a…6c0f5b')).toBeInTheDocument()
    expect(screen.getByTestId('unilateral-exit-node-detail')).not.toHaveTextContent(spendTxid)

    await user.click(screen.getByRole('button', { name: `Copy VTXO id ${txid}:0` }))
    expect(writeText).toHaveBeenCalledWith(`${txid}:0`)
    await user.click(screen.getByRole('button', { name: `Copy transaction id ${spendTxid}` }))
    expect(writeText).toHaveBeenCalledWith(spendTxid)
  })
})
