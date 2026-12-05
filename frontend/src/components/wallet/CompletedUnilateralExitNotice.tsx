import { Copy, ExternalLink } from 'lucide-react'
import { toast } from 'sonner'
import { DesignBanner } from '@/components/design/DesignBanner'
import { designTypeClassName } from '@/components/design/design-type'
import { blockchainExplorerTransactionUrl } from '@/lib/arkade/arkade-exit-utils'
import { cn } from '@/lib/shared/utils'
import type { NetworkMode } from '@/stores/walletStore'

interface CompletedUnilateralExitNoticeProps {
  txid: string
  networkMode: NetworkMode | null | undefined
  onDismiss: () => void
}

export function CompletedUnilateralExitNotice({
  txid,
  networkMode,
  onDismiss,
}: CompletedUnilateralExitNoticeProps) {
  const explorerUrl = blockchainExplorerTransactionUrl(networkMode, txid)
  const dismissAction = { label: 'Dismiss', onClick: onDismiss }
  const viewTransactionAction =
    explorerUrl == null
      ? null
      : {
          label: 'View transaction',
          href: explorerUrl,
          icon: <ExternalLink aria-hidden />,
        }

  return (
    <DesignBanner
      status="success"
      role="status"
      data-testid="arkade-complete-exit-txid"
      title="Unilateral exit completed"
      description="Sweep transaction:"
      optionalContent={
        <p className={cn('break-all', designTypeClassName.addresses)}>{txid}</p>
      }
      primaryAction={{
        label: 'Copy txid',
        icon: <Copy aria-hidden />,
        onClick: () => {
          void navigator.clipboard.writeText(txid).then(
            () => toast.success('Sweep transaction id copied'),
            () => toast.error('Failed to copy sweep transaction id'),
          )
        },
      }}
      secondaryAction={viewTransactionAction ?? dismissAction}
      tertiaryAction={viewTransactionAction == null ? undefined : dismissAction}
    />
  )
}
