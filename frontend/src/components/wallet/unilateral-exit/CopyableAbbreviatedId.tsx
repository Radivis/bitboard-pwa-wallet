import { Copy } from 'lucide-react'
import { toast } from 'sonner'
import { designFocusClassName } from '@/components/design/design-classes'
import { cn } from '@/lib/shared/utils'
import { truncateAddress } from '@/lib/wallet/bitcoin-utils'

const COPIED_VTXO_ID_MESSAGE = 'VTXO id copied'
const COPIED_TRANSACTION_ID_MESSAGE = 'Transaction id copied to clipboard'

function abbreviateIdentifier(identifier: string): string {
  return truncateAddress(identifier, 8, 8)
}

function formatAbbreviatedVtxoOutpoint(txid: string, vout: number): string {
  return `${abbreviateIdentifier(txid)}:${vout}`
}

export function CopyableAbbreviatedId({
  displayText,
  copyText,
  copyAriaLabel,
  copiedMessage,
}: {
  displayText: string
  copyText: string
  copyAriaLabel: string
  copiedMessage: string
}) {
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      <span className="design-type-addresses min-w-0">{displayText}</span>
      <button
        type="button"
        aria-label={copyAriaLabel}
        className={cn(
          'inline-flex size-6 shrink-0 items-center justify-center text-[var(--design-text-regular)]',
          designFocusClassName,
        )}
        onClick={(event) => {
          event.stopPropagation()
          void copyIdentifier(copyText, copiedMessage)
        }}
      >
        <Copy className="size-6" aria-hidden />
      </button>
    </span>
  )
}

export function CopyableAbbreviatedVtxoOutpoint({
  txid,
  vout,
}: {
  txid: string
  vout: number
}) {
  const outpointId = `${txid}:${vout}`
  return (
    <CopyableAbbreviatedId
      displayText={formatAbbreviatedVtxoOutpoint(txid, vout)}
      copyText={outpointId}
      copyAriaLabel={`Copy VTXO id ${outpointId}`}
      copiedMessage={COPIED_VTXO_ID_MESSAGE}
    />
  )
}

export function CopyableAbbreviatedTxid({ txid }: { txid: string }) {
  return (
    <CopyableAbbreviatedId
      displayText={abbreviateIdentifier(txid)}
      copyText={txid}
      copyAriaLabel={`Copy transaction id ${txid}`}
      copiedMessage={COPIED_TRANSACTION_ID_MESSAGE}
    />
  )
}

async function copyIdentifier(text: string, copiedMessage: string) {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    return
  }
  toast.success(copiedMessage)
}
