import { Check, Loader2 } from 'lucide-react'
import { BitcoinSatUnit } from '@/components/icons/BitcoinSatUnit'
import { getNetworkUnitIndicator } from '@/lib/wallet/bitcoin-display-unit'
import { selectCommittedNetworkMode, useWalletStore } from '@/stores/walletStore'
import { ArkadeSharedLeafUnilateralExitInfomodeContent } from '@/components/arkade/infomode/ArkadeSharedLeafUnilateralExitInfomodeContent'
import { InfomodeWrapper } from '@/components/infomode/InfomodeWrapper'
import { DesignSwitch } from '@/components/design/DesignSwitch'
import { ARKADE_INFOMODE_IDS } from '@/lib/arkade/arkade-infomode'
import {
  formatUnilateralExitTxTypeLabel,
  resolveUnilateralExitNodeIconKind,
  unilateralExitNodeIconComponent,
} from '@/lib/arkade/unilateral-exit-node-icons'
import {
  hostOutpointsForTxid,
  leafOutpointsForTxid,
  parseUnilateralExitNodeId,
  shortTxid,
} from '@/lib/arkade/unilateral-exit-topology'
import { canSelectUnilateralExitLeafForUnroll } from '@/lib/arkade/unilateral-exit-job-reconcile'
import { cn } from '@/lib/shared/utils'
import { formatUnilateralExitVtxoExpiryRemaining } from '@/lib/arkade/unilateral-exit-vtxo-expiry'
import {
  formatVtxoExitPhaseCopy,
  lookupVtxoExitChildPhase,
  vtxoExitPhaseCopyFromPhase,
} from '@/lib/wallet/lifecycle/unilateral-exit/vtxo-exit-selectors'
import type { VtxoExitChildSnapshotMap } from '@/lib/wallet/lifecycle/unilateral-exit/vtxo-exit-machine-types'
import type {
  ArkadeUnilateralExitHostOutpoint,
  ArkadeUnilateralExitNodeStatus,
  ArkadeUnilateralExitTopology,
  ArkadeVtxoOutpoint,
} from '@/workers/arkade-api'
import { includesArkadeVtxoOutpoint } from '@/workers/arkade-api'
import {
  DesignCard,
  DesignCardContent,
  DesignCardDescription,
  DesignCardHeader,
  DesignCardTitle,
} from '@/components/design/DesignCard'
import {
  CopyableAbbreviatedId,
  CopyableAbbreviatedTxid,
  CopyableAbbreviatedVtxoOutpoint,
} from '@/components/wallet/unilateral-exit/CopyableAbbreviatedId'


interface UnilateralExitNodeDetailCardProps {
  topology: ArkadeUnilateralExitTopology
  focusedNodeId: string
  nodeStatuses: ArkadeUnilateralExitNodeStatus[]
  selectedLeafOutpoints: ArkadeVtxoOutpoint[]
  onToggleLeafTxGroup: (outpoints: ArkadeVtxoOutpoint[]) => void
  startableOutpoints?: ArkadeVtxoOutpoint[]
  selectionLocked?: boolean
  vtxoExitSnapshots?: VtxoExitChildSnapshotMap
}

type NodeDetailVtxoRow = {
  key: string
  txid: string
  vout: number
  amountSats: number | null
  expiryLabel: string | null
}

function resolveNodeStatus(
  txid: string,
  nodeStatuses: ArkadeUnilateralExitNodeStatus[],
): ArkadeUnilateralExitNodeStatus {
  return (
    nodeStatuses.find((status) => status.txid === txid) ?? {
      txid,
      confirmations: 0,
      status: 'pending',
    }
  )
}

function vtxoRowsForFocusedTx(params: {
  hostOutpoints: ArkadeUnilateralExitHostOutpoint[]
  leafOutpoints: ArkadeVtxoOutpoint[]
  nowSeconds: number
}): NodeDetailVtxoRow[] {
  if (params.hostOutpoints.length > 0) {
    return params.hostOutpoints.map((hostOutpoint) => ({
      key: `${hostOutpoint.txid}:${hostOutpoint.vout}`,
      txid: hostOutpoint.txid,
      vout: hostOutpoint.vout,
      amountSats: hostOutpoint.amountSats,
      expiryLabel: formatUnilateralExitVtxoExpiryRemaining(
        hostOutpoint.expiresAt,
        params.nowSeconds,
      ),
    }))
  }
  return params.leafOutpoints.map((leafOutpoint) => ({
    key: `${leafOutpoint.txid}:${leafOutpoint.vout}`,
    txid: leafOutpoint.txid,
    vout: leafOutpoint.vout,
    amountSats: null,
    expiryLabel: null,
  }))
}

function NodeDetailVtxoOutpointRow({
  vtxoRow,
  phaseLabel,
}: {
  vtxoRow: NodeDetailVtxoRow
  phaseLabel: string
}) {
  const networkMode = useWalletStore(selectCommittedNetworkMode)
  return (
    <li>
      {/* Elevation-2 fill on an elevation-1 card uses the elevation-1 shadow stack. */}
      <DesignCard
        cornerSize="small"
        className="bg-[var(--design-elevation-2)]"
        data-testid="unilateral-exit-vtxo-outpoint"
      >
        <DesignCardContent className="design-type-regular flex-row items-center justify-between gap-3 pt-6">
          <CopyableAbbreviatedVtxoOutpoint txid={vtxoRow.txid} vout={vtxoRow.vout} />
          <span className="text-right text-muted-foreground">
            {vtxoRow.amountSats != null ? (
              <span className="design-type-addresses block tabular-nums">
                {vtxoRow.amountSats}<BitcoinSatUnit
                  indicator={getNetworkUnitIndicator(networkMode)}
                  className="ml-[0.5ch]"
                />
              </span>
            ) : null}
            {phaseLabel !== '' ? (
              <span className="block" data-testid="unilateral-exit-vtxo-phase">
                {phaseLabel}
              </span>
            ) : null}
            {vtxoRow.expiryLabel != null ? (
              <span className="block" data-testid="unilateral-exit-vtxo-expiry">
                {vtxoRow.expiryLabel}
              </span>
            ) : null}
          </span>
        </DesignCardContent>
      </DesignCard>
    </li>
  )
}

function phaseLabelForVtxoRow(
  vtxoExitSnapshots: VtxoExitChildSnapshotMap,
  vtxoRow: NodeDetailVtxoRow,
): string {
  return formatVtxoExitPhaseCopy(
    vtxoExitPhaseCopyFromPhase(
      lookupVtxoExitChildPhase(vtxoExitSnapshots, vtxoRow.txid, vtxoRow.vout),
    ),
  )
}

export function UnilateralExitNodeDetailCard({
  topology,
  focusedNodeId,
  nodeStatuses,
  selectedLeafOutpoints,
  onToggleLeafTxGroup,
  startableOutpoints,
  selectionLocked = false,
  vtxoExitSnapshots = {},
}: UnilateralExitNodeDetailCardProps) {
  const { txid } = parseUnilateralExitNodeId(focusedNodeId)
  const topologyNode = topology.nodes.find((node) => node.txid === txid)
  const exitStartLeafOutpoints = leafOutpointsForTxid(topology, txid)
  const hostOutpointsForTx = hostOutpointsForTxid(topology, txid)
  const isExitStartLeaf = exitStartLeafOutpoints.length > 0
  const vtxoRows = vtxoRowsForFocusedTx({
    hostOutpoints: hostOutpointsForTx,
    leafOutpoints: exitStartLeafOutpoints,
    nowSeconds: Math.floor(Date.now() / 1000),
  })
  const txType = topologyNode?.txType ?? 'unknown'
  const status = resolveNodeStatus(txid, nodeStatuses)
  const iconKind = resolveUnilateralExitNodeIconKind({ txType, isLeaf: isExitStartLeaf })
  const Icon = unilateralExitNodeIconComponent(iconKind)
  const allLeafOutpointsSelected =
    exitStartLeafOutpoints.length > 0 &&
    exitStartLeafOutpoints.every((outpoint) =>
      includesArkadeVtxoOutpoint(selectedLeafOutpoints, outpoint),
    )
  const leafSelectEnabled = canSelectUnilateralExitLeafForUnroll({
    leafOutpoints: exitStartLeafOutpoints,
    startableOutpoints: startableOutpoints ?? exitStartLeafOutpoints,
    selectionLocked,
  })

  const statusLabel =
    status.status === 'confirmed'
      ? 'Confirmed on chain'
      : status.status === 'inProgress'
        ? 'In progress'
        : 'Pending'

  return (
    <DesignCard data-testid="unilateral-exit-node-detail">
      <DesignCardHeader className={vtxoRows.length > 0 ? undefined : 'pb-6'}>
        <div className="flex items-start gap-3">
          <div
            className={cn(
              'flex size-11 shrink-0 items-center justify-center rounded-full bg-background',
              topologyNode != null && 'border-2 border-muted-foreground/20',
            )}
          >
            <Icon className="size-5 text-foreground" aria-hidden />
          </div>
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <DesignCardTitle>
                {formatUnilateralExitTxTypeLabel(txType, isExitStartLeaf)}
              </DesignCardTitle>
              {status.status === 'confirmed' && (
                <Check className="size-4 text-green-600" aria-label={statusLabel} />
              )}
              {status.status === 'inProgress' && (
                <Loader2 className="size-4 animate-spin text-blue-600" aria-label={statusLabel} />
              )}
            </div>
            <CopyableAbbreviatedTxid txid={txid} />
            <DesignCardDescription>
              {statusLabel}
              {status.confirmations > 0 ? ` · ${status.confirmations} conf` : ''}
            </DesignCardDescription>
            {topologyNode != null && topologyNode.spends.length > 0 && (
              <DesignCardDescription className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span>Spends:</span>
                {topologyNode.spends.map((spendTxid) => (
                  <CopyableAbbreviatedId
                    key={spendTxid}
                    displayText={shortTxid(spendTxid)}
                    copyText={spendTxid}
                    copyAriaLabel={`Copy transaction id ${spendTxid}`}
                    copiedMessage="Transaction id copied to clipboard"
                  />
                ))}
              </DesignCardDescription>
            )}
          </div>
        </div>
      </DesignCardHeader>
      {vtxoRows.length > 0 && (
        <DesignCardContent className="space-y-3">
          <div className="space-y-2">
            <p className="design-type-metadata text-muted-foreground">
              VTXO outpoints on this {isExitStartLeaf ? 'leaf' : 'node'}
            </p>
            <ul className="space-y-3">
              {vtxoRows.map((vtxoRow) => (
                <NodeDetailVtxoOutpointRow
                  key={vtxoRow.key}
                  vtxoRow={vtxoRow}
                  phaseLabel={phaseLabelForVtxoRow(vtxoExitSnapshots, vtxoRow)}
                />
              ))}
            </ul>
          </div>
          {isExitStartLeaf && (
            <div
              className="flex items-center justify-center gap-4"
              data-testid="unilateral-exit-leaf-select"
            >
              <InfomodeWrapper
                infoId={ARKADE_INFOMODE_IDS.sharedLeafUnilateralExit}
                infoComponent={ArkadeSharedLeafUnilateralExitInfomodeContent}
                as="span"
              >
                <span className="design-type-regular">Select this leaf for exit</span>
              </InfomodeWrapper>
              <DesignSwitch
                aria-label="Select this leaf for exit"
                className="shrink-0"
                data-testid="unilateral-exit-leaf-select-switch"
                disabled={!leafSelectEnabled}
                value={allLeafOutpointsSelected ? 'on' : 'off'}
                onValueChange={(next) => {
                  const nextSelected = next === 'on'
                  if (nextSelected !== allLeafOutpointsSelected) {
                    onToggleLeafTxGroup(exitStartLeafOutpoints)
                  }
                }}
                options={[
                  { value: 'off', label: 'No' },
                  { value: 'on', label: 'Yes' },
                ]}
              />
            </div>
          )}
        </DesignCardContent>
      )}
    </DesignCard>
  )
}
