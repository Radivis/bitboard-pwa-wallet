import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { BarkExitTreeGraph } from '@/components/bark/BarkExitTreeGraph'
import { UnilateralExitTreeGraph } from '@/components/wallet/unilateral-exit/UnilateralExitTreeGraph'
import {
  exitTreeNodeFillClassName,
  exitTreeNodeShadowClassName,
} from '@/components/wallet/unilateral-exit/exit-tree-node-surface'
import type { ArkadeUnilateralExitTopology } from '@/workers/arkade-api'
import type { BarkExitGraphNode } from '@/workers/bark-api'

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

globalThis.ResizeObserver = ResizeObserverStub

const designTokensPath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../design-tokens.css',
)
const designTokens = readFileSync(designTokensPath, 'utf8')

const CONFIRMED_TXID = 'aaaaaaaa'
const OPEN_TXID = 'bbbbbbbb'

const barkNodes: BarkExitGraphNode[] = [
  {
    txid: CONFIRMED_TXID,
    spends: [],
    leafVtxoIds: [],
    status: 'confirmed',
    needsChild: false,
    waitingOnTxids: [],
    txType: 'commitment',
  },
  {
    txid: OPEN_TXID,
    spends: [CONFIRMED_TXID],
    leafVtxoIds: ['vtxo-1'],
    status: 'pending',
    needsChild: false,
    waitingOnTxids: [],
    txType: 'tree',
  },
]

const arkadeTopology: ArkadeUnilateralExitTopology = {
  nodes: [
    { txid: CONFIRMED_TXID, txType: 'commitment', spends: [] },
    { txid: OPEN_TXID, txType: 'tree', spends: [CONFIRMED_TXID] },
  ],
  leafOutpoints: [{ txid: OPEN_TXID, vout: 0 }],
  hostOutpoints: [],
  exitBranchTxids: [OPEN_TXID],
  commitmentTxids: [CONFIRMED_TXID],
}

function expectExitTreeGraphControls(): void {
  const controls = screen.getByTestId('exit-tree-graph-controls')
  expect(controls.className).toContain('gap-2')
  expect(controls.querySelector('.react-flow__controls-button')).toBeNull()

  for (const name of ['Zoom In', 'Zoom Out', 'Fit View']) {
    const button = screen.getByRole('button', { name })
    expect(button).toHaveAttribute('data-slot', 'design-button')
    expect(button).toHaveAttribute('data-type', 'tertiary')
    expect(button.className).toContain('border-[var(--design-stroke-tertiary)]')
    expect(controls).toContainElement(button)
  }
}

function expectExitTreeNodeSurface(
  node: HTMLElement,
  confirmed: boolean,
): void {
  expect(node).toHaveAttribute('data-slot', 'exit-tree-node')
  expect(node).toHaveAttribute('data-confirmed', confirmed ? 'true' : 'false')
  expect(node.className).toContain(exitTreeNodeFillClassName(confirmed))
  if (confirmed) {
    expect(node.className).not.toContain(exitTreeNodeShadowClassName)
  } else {
    expect(node.className).toContain(exitTreeNodeShadowClassName)
  }
  expect(node.className).not.toContain('bg-background')
  expect(node.className).not.toContain('shadow-sm')
}

describe('exit tree node elevation', () => {
  it('gives unconfirmed nodes the relative elevation 2 shadow and confirmed nodes none', () => {
    const rulesStart = designTokens.indexOf('[data-slot="exit-tree-node"]')
    const nodeRules = designTokens.slice(
      rulesStart,
      designTokens.indexOf('[data-slot="design-vtxo-card"]'),
    )

    expect(nodeRules).toContain('0 2px 6px 2px rgb(0 0 0 / 0.15)')
    expect(nodeRules).toContain('0 4px 10px 0 rgb(0 0 0 / 0.25)')
    expect(nodeRules).toContain('inset 0 4px 9px 0 rgb(236 235 239 / 0.08)')
    expect(nodeRules).not.toContain('0 1px 3px 1px rgb(0 0 0 / 0.15)')
    expect(nodeRules).not.toContain('inset 0 4px 7px 0 rgb(245 244 246 / 0.08)')
    expect(nodeRules).not.toContain('0 5px 12px 0 rgb(0 0 0 / 0.25)')
    expect(nodeRules).not.toContain('inset 0 4px 11px 0 rgb(229 227 232 / 0.08)')
  })

  it('paints Bark exit-tree nodes from the checkmark', async () => {
    render(
      <BarkExitTreeGraph
        nodes={barkNodes}
        exitRows={[]}
        emptySelection={false}
        errorMessage={null}
        vtxoRows={[]}
        unfundedParentTxids={[]}
      />,
    )

    expectExitTreeNodeSurface(
      await screen.findByTestId(`bark-exit-tree-node-${CONFIRMED_TXID}`),
      true,
    )
    expectExitTreeNodeSurface(screen.getByTestId(`bark-exit-tree-node-${OPEN_TXID}`), false)
    expectExitTreeGraphControls()
  })

  it('paints Arkade exit-tree nodes from the checkmark', async () => {
    render(
      <UnilateralExitTreeGraph
        renderEpoch={0}
        topology={arkadeTopology}
        selectedLeafOutpoints={[]}
        nodeStatuses={[
          { txid: CONFIRMED_TXID, confirmations: 1, status: 'confirmed' },
          { txid: OPEN_TXID, confirmations: 0, status: 'pending' },
        ]}
        vtxoExitSnapshots={{}}
        inProgressOverlay={null}
        focusedNodeId={null}
        onNodeFocus={() => {}}
      />,
    )

    expectExitTreeNodeSurface(
      await screen.findByTestId(`unilateral-exit-node-${CONFIRMED_TXID}`),
      true,
    )
    expectExitTreeNodeSurface(
      screen.getByTestId(`unilateral-exit-leaf-node-${OPEN_TXID}`),
      false,
    )
    expectExitTreeGraphControls()
  })
})
