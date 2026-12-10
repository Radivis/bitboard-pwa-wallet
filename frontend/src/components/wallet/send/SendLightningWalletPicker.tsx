import { Loader2, Zap } from 'lucide-react'
import { Label } from '@/components/ui/label'
import { BitcoinAmountDisplay } from '@/components/BitcoinAmountDisplay'
import type { ConnectedLightningWallet } from '@/lib/lightning/lightning-backend-service'
import { cn } from '@/lib/shared/utils'
import { DesignCard, DesignCardDescription } from '@/components/design/DesignCard'


type BalanceQuery = {
  isPending: boolean
  isError: boolean
  data?: { balanceSats: number }
}

export function SendLightningWalletPicker(props: {
  connectedLightningWallets: ConnectedLightningWallet[]
  balanceQueries: BalanceQuery[]
  selectedConnectionId: string | null
  onSelectConnection: (id: string) => void
  disabled: boolean
}) {
  const {
    connectedLightningWallets,
    balanceQueries,
    selectedConnectionId,
    onSelectConnection,
    disabled,
  } = props

  if (connectedLightningWallets.length === 0) return null

  return (
    <div className="space-y-2">
      <Label>Pay from Lightning wallet</Label>
      <DesignCardDescription>
        {connectedLightningWallets.length > 1
          ? 'Select which connected wallet should pay this invoice.'
          : 'Using your connected Lightning wallet for this network.'}
      </DesignCardDescription>
      <ul className="space-y-2">
        {connectedLightningWallets.map((connection, index) => {
          const balanceQuery = balanceQueries[index]
          const isSelected = connection.id === selectedConnectionId
          return (
            <li key={connection.id}>
              <DesignCard
                elevation={2}
                cornerSize="small"
                className={cn(isSelected && 'bg-[var(--design-nav-background-selected)]')}
              >
              <button
                type="button"
                disabled={disabled}
                onClick={() => onSelectConnection(connection.id)}
                className="design-type-regular flex w-full items-center justify-between gap-2 p-3 text-left"
              >
                <span className="design-type-emphasis min-w-0 flex-1">{connection.label}</span>
                <span className="flex shrink-0 items-center gap-1 tabular-nums text-muted-foreground">
                  {balanceQuery?.isPending ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : balanceQuery?.isError ? (
                    <span className="text-[var(--design-status-error-foreground)]">—</span>
                  ) : (
                    <>
                      <Zap className="h-3 w-3" />
                      <BitcoinAmountDisplay
                        amountSats={balanceQuery?.data?.balanceSats ?? 0}
                        size="sm"
                        className="inline text-muted-foreground"
                        allowUnitToggle={false}
                      />
                    </>
                  )}
                </span>
              </button>
              </DesignCard>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
