import type { ReactNode } from 'react'
import { Bitcoin, Copy, Helicopter } from 'lucide-react'
import { toast } from 'sonner'

import { BitcoinAmountDisplay } from '@/components/BitcoinAmountDisplay'
import { designFocusClassName } from '@/components/design/design-classes'
import { designTypeClassName } from '@/components/design/design-type'
import { truncateAddress } from '@/lib/wallet/bitcoin-utils'
import { cn } from '@/lib/shared/utils'

const EMERGENCY_EXIT_PHASE_LABEL = 'Emergency exit phase:'
const EMERGENCY_EXIT_PHASE_PREFIX = `${EMERGENCY_EXIT_PHASE_LABEL} `

export type DesignVtxoCardProps = {
  amountSats: number
  statusIcon: ReactNode
  statusLabel: string
  tags?: ReactNode
  vtxoId: string
  createdAtLabel?: string | null
  expiresLabel: string
  lockLine?: string | null
  emergencyExitPhaseLine?: string | null
  emergencyExitPhaseTitle?: string | null
  testId?: string
  amountTestId?: string
  expiryTestId?: string
  lockLineTestId?: string
  emergencyExitTestId?: string
  className?: string
}

export function DesignVtxoCard({
  amountSats,
  statusIcon,
  statusLabel,
  tags = null,
  vtxoId,
  createdAtLabel = null,
  expiresLabel,
  lockLine = null,
  emergencyExitPhaseLine = null,
  emergencyExitPhaseTitle = null,
  testId,
  amountTestId,
  expiryTestId,
  lockLineTestId,
  emergencyExitTestId,
  className,
}: DesignVtxoCardProps) {
  const emergencyExitPhase = visibleEmergencyExitPhase(emergencyExitPhaseLine)

  return (
    <div
      data-slot="design-vtxo-card"
      data-testid={testId}
      className={cn(
        'design-ui flex w-full flex-col items-center gap-2 rounded-[24px] px-6 py-3',
        className,
      )}
    >
      <div className="flex w-full items-center justify-between gap-2">
        <Bitcoin className="size-6 shrink-0 text-[var(--design-text-regular)]" aria-hidden />
        <BitcoinAmountDisplay amountSats={amountSats} data-testid={amountTestId} />
      </div>

      <div className="flex items-center justify-center gap-2 text-[var(--design-text-regular)]">
        <span className="inline-flex shrink-0 [&_svg]:size-4">{statusIcon}</span>
        <span className={designTypeClassName.emphasis}>{statusLabel}</span>
      </div>

      {tags != null ? (
        <div className="flex flex-wrap items-center justify-center gap-2">{tags}</div>
      ) : null}

      <VtxoIdRow vtxoId={vtxoId} />

      {createdAtLabel != null ? (
        <VtxoMetadataRow label="Created" value={createdAtLabel} />
      ) : null}
      <VtxoMetadataRow label="Expires" value={expiresLabel} testId={expiryTestId} />

      {lockLine != null && lockLine !== '' ? (
        <p
          data-testid={lockLineTestId}
          className={cn(
            designTypeClassName.metadata,
            'w-full text-left text-[var(--design-text-subdued)]',
          )}
        >
          {lockLine}
        </p>
      ) : null}

      {emergencyExitPhase != null ? (
        <EmergencyExitPhase
          phaseCopy={emergencyExitPhase}
          title={emergencyExitPhaseTitle}
          testId={emergencyExitTestId}
        />
      ) : null}
    </div>
  )
}

function VtxoIdRow({ vtxoId }: { vtxoId: string }) {
  return (
    <div className="flex w-full items-center justify-between gap-2">
      <span className={cn(designTypeClassName.regular, 'shrink-0 text-[var(--design-text-subdued)]')}>
        ID
      </span>
      <span className="flex min-w-0 items-center gap-2">
        <span
          className={cn(
            designTypeClassName.addresses,
            'min-w-0 text-right text-[var(--design-text-regular)]',
          )}
        >
          {truncateAddress(vtxoId, 8, 8)}
        </span>
        <button
          type="button"
          aria-label={`Copy VTXO id ${vtxoId}`}
          className={cn(
            'inline-flex size-6 shrink-0 items-center justify-center text-[var(--design-text-regular)]',
            designFocusClassName,
          )}
          onClick={() => void copyVtxoId(vtxoId)}
        >
          <Copy className="size-6" aria-hidden />
        </button>
      </span>
    </div>
  )
}

function VtxoMetadataRow({
  label,
  value,
  testId,
}: {
  label: string
  value: string
  testId?: string
}) {
  return (
    <div data-testid={testId} className="flex w-full items-center justify-between gap-2">
      <span
        className={cn(designTypeClassName.metadata, 'shrink-0 text-[var(--design-text-subdued)]')}
      >
        {label}
      </span>
      <span
        className={cn(designTypeClassName.metadata, 'text-right text-[var(--design-text-regular)]')}
      >
        {value}
      </span>
    </div>
  )
}

function EmergencyExitPhase({
  phaseCopy,
  title,
  testId,
}: {
  phaseCopy: string
  title?: string | null
  testId?: string
}) {
  return (
    <div
      data-testid={testId}
      title={title != null && title !== '' ? title : undefined}
      className="flex w-full max-w-full items-center justify-center gap-2.5"
    >
      <Helicopter className="size-6 shrink-0 text-[var(--design-text-regular)]" aria-hidden />
      <div className={cn(designTypeClassName.metadata, 'min-w-0')}>
        <p className="text-[var(--design-text-subdued)]">{EMERGENCY_EXIT_PHASE_LABEL}</p>
        {' '}
        <p className="break-all text-[var(--design-text-regular)]">{phaseCopy}</p>
      </div>
    </div>
  )
}

function visibleEmergencyExitPhase(line: string | null | undefined): string | null {
  if (line == null) return null
  const phaseCopy = emergencyExitPhaseCopy(line).trim()
  if (phaseCopy === '') return null
  return phaseCopy
}

function emergencyExitPhaseCopy(line: string): string {
  if (!line.startsWith(EMERGENCY_EXIT_PHASE_PREFIX)) return line
  return line.slice(EMERGENCY_EXIT_PHASE_PREFIX.length)
}

async function copyVtxoId(vtxoId: string) {
  try {
    await navigator.clipboard.writeText(vtxoId)
  } catch {
    return
  }
  toast.success('VTXO id copied')
}
