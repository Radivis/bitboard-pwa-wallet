import { Link } from '@tanstack/react-router'
import { Loader2, Wallet } from 'lucide-react'
import { ArkadeIcon } from '@/components/icons/ArkadeIcon'
import { ArkadeSessionGate } from '@/components/arkade/ArkadeSessionGate'
import { ArkadeOffboardInfomodeContent } from '@/components/arkade/infomode/ArkadeOffboardInfomodeContent'
import { ArkadeExitOperatorFeesInfomodeContent } from '@/components/arkade/infomode/ArkadeExitOperatorFeesInfomodeContent'
import { InfomodeWrapper } from '@/components/infomode/InfomodeWrapper'
import { PageHeader } from '@/components/PageHeader'
import { DesignButton } from '@/components/design/DesignButton'
import { DesignInput } from '@/components/design/DesignInput'
import { UniversalAmountInput } from '@/components/UniversalAmountInput'
import { Label } from '@/components/ui/label'
import { BitcoinAmountDisplay } from '@/components/BitcoinAmountDisplay'
import { ARKADE_INFOMODE_IDS } from '@/lib/arkade/arkade-infomode'
import { isArkadeActiveForNetworkMode } from '@/lib/arkade/arkade-utils'
import { formatIntentFeePrograms } from '@/lib/arkade/arkade-exit-utils'
import {
  arkadeCooperativeExitSpendableSats,
  arkadeHasPendingRecoveryDueToExpiredSignerBalance,
  formatOffboardEstimateError,
} from '@/lib/arkade/arkade-offboard'
import { useArkadeLoadLifecycleSnapshot } from '@/hooks/useArkadeLifecycleSnapshots'
import { useArkadeOffboardFlow } from '@/hooks/useArkadeOffboardFlow'
import { selectCommittedNetworkMode, useWalletStore } from '@/stores/walletStore'
import {
  universalAmountEntryLabel,
  useUniversalAmountEntry,
} from '@/lib/wallet/universal-amount'
import { DesignCard, DesignCardDescription } from '@/components/design/DesignCard'

type CollaborativeExitFlow = ReturnType<typeof useArkadeOffboardFlow>

interface ArkadeOffboardContentProps {
  exitFlow: CollaborativeExitFlow
}

function ArkadeOffboardFeeEstimateView({
  collaborativeFeeQuery,
}: {
  collaborativeFeeQuery: CollaborativeExitFlow['collaborativeFeeQuery']
}) {
  return (
    <>
      {collaborativeFeeQuery.isLoading && collaborativeFeeQuery.data == null && (
        <DesignCardDescription className="flex items-center gap-2">
          <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
          Loading fee estimate…
        </DesignCardDescription>
      )}
      {collaborativeFeeQuery.isError && (
        <p className="design-type-regular text-[var(--design-status-error-foreground)]">
          Could not load operator fee policy. You can still offboard; fees apply at settlement.
        </p>
      )}
      {collaborativeFeeQuery.data && (
        <DesignCard className="design-type-regular gap-1 p-4">
          <p className="design-type-emphasis">
            <InfomodeWrapper
              infoId={ARKADE_INFOMODE_IDS.exitOperatorFees}
              infoComponent={ArkadeExitOperatorFeesInfomodeContent}
              as="span"
            >
              Operator fees (estimate)
            </InfomodeWrapper>
          </p>
          <DesignCardDescription>
            {/* txFeeRate is operator metadata only; estimates below come from CEL intent fees. */}
            Settlement fee rate: {collaborativeFeeQuery.data.txFeeRate} · Intent fees:{' '}
            {formatIntentFeePrograms(collaborativeFeeQuery.data.intentFeeConfigured)}
          </DesignCardDescription>
          {collaborativeFeeQuery.data.estimatedTotalFeeSats != null && (
            <p>
              Estimated operator fee:{' '}
              <BitcoinAmountDisplay
                amountSats={collaborativeFeeQuery.data.estimatedTotalFeeSats}
                size="sm"
              />
            </p>
          )}
          {collaborativeFeeQuery.data.estimatedReceiveSats != null && (
            <p>
              Estimated on-chain receive:{' '}
              <BitcoinAmountDisplay
                amountSats={collaborativeFeeQuery.data.estimatedReceiveSats}
                size="sm"
              />
            </p>
          )}
          {collaborativeFeeQuery.data.changeSats != null &&
            collaborativeFeeQuery.data.changeSats > 0 && (
              <DesignCardDescription>
                The operator fee is taken from the Ark change.
              </DesignCardDescription>
            )}
          {collaborativeFeeQuery.data.estimateError && (
            <p className="text-amber-700 dark:text-amber-300">
              {formatOffboardEstimateError(collaborativeFeeQuery.data)}
            </p>
          )}
          <DesignCardDescription>
            Approximate only; actual settlement fees may differ slightly.
          </DesignCardDescription>
        </DesignCard>
      )}
    </>
  )
}

export function ArkadeOffboardContent({ exitFlow }: ArkadeOffboardContentProps) {
  const amountEntry = useUniversalAmountEntry()
  const {
    networkMode,
    currentAddress,
    balanceQuery,
    collabDestination,
    setCollabDestination,
    collabAmountSats,
    setCollabAmountSats,
    collabAmountError,
    collaborativeFeeQuery,
    offboardMutation,
    offboardSubmitPhase,
    canOffboard,
    offboardBlockedByRotation,
    handleOffboard,
  } = exitFlow

  return (
    <div className="max-w-md space-y-4">
      <DesignCardDescription>
        <InfomodeWrapper
          infoId={ARKADE_INFOMODE_IDS.offboard}
          infoComponent={ArkadeOffboardInfomodeContent}
          as="span"
        >
          Withdraw VTXOs to an on-chain address with the Arkade operator. Requires operator
          connectivity; faster and cheaper than unilateral exit.
        </InfomodeWrapper>
      </DesignCardDescription>
      {offboardBlockedByRotation && (
        <p
          className="design-type-regular rounded-md border border-amber-500/40 bg-amber-500/10 p-2 text-amber-900 dark:text-amber-100"
          data-testid="arkade-collab-exit-rotation-blocked"
        >
          Operator signer rotation cutoff has passed. Offboard is no longer available for affected
          VTXOs — use unilateral exit instead.
        </p>
      )}
      {networkMode === 'mainnet' && (
        <p className="design-type-regular rounded-md border border-amber-500/40 bg-amber-500/10 p-2 text-amber-900 dark:text-amber-100">
          You are on mainnet. Confirm the destination address before offboarding.
        </p>
      )}
      <div className="space-y-2">
        <Label htmlFor="arkade-collab-destination">On-chain destination</Label>
        <DesignInput
          id="arkade-collab-destination"
          leadingIcon={Wallet}
          value={collabDestination}
          onChange={(event) => setCollabDestination(event.target.value)}
          placeholder="bc1…"
          autoComplete="off"
        />
        {currentAddress && (
          <DesignButton
            type="button"
            appearance="tertiary"
            onClick={() => setCollabDestination(currentAddress)}
          >
            Use current receive address
          </DesignButton>
        )}
      </div>
      <div className="space-y-2">
        <Label htmlFor="arkade-collab-amount">
          Amount ({universalAmountEntryLabel(amountEntry)}, optional)
        </Label>
        <UniversalAmountInput
          id="arkade-collab-amount"
          value={collabAmountSats}
          onChange={setCollabAmountSats}
          placeholder="Leave empty for full balance"
          notifications={
            collabAmountError ? [{ type: 'error', message: collabAmountError }] : undefined
          }
        />
        {balanceQuery.data && (
          <DesignCardDescription className="space-y-0.5">
            <p>
              Offboard spendable:{' '}
              <BitcoinAmountDisplay
                amountSats={arkadeCooperativeExitSpendableSats(
                  balanceQuery.data,
                  collaborativeFeeQuery.data,
                )}
                size="sm"
              />
            </p>
            {arkadeHasPendingRecoveryDueToExpiredSignerBalance(balanceQuery.data) && (
              <p data-testid="arkade-collab-exit-pending-recovery-due-to-expired-signer">
                Pending recovery (unilateral exit only):{' '}
                <BitcoinAmountDisplay
                  amountSats={balanceQuery.data.pendingRecoveryDueToExpiredSignerSats ?? 0}
                  size="sm"
                />
              </p>
            )}
          </DesignCardDescription>
        )}
      </div>
      <ArkadeOffboardFeeEstimateView collaborativeFeeQuery={collaborativeFeeQuery} />
      <div className="flex flex-wrap gap-2">
        <DesignButton type="button" appearance="secondary" asChild>
          <Link to="/wallet/management">Back to Management</Link>
        </DesignButton>
        <DesignButton
          type="button"
          disabled={!canOffboard || offboardMutation.isPending}
          onClick={handleOffboard}
          icon={
            offboardSubmitPhase ? (
              <Loader2 className="animate-spin" aria-hidden />
            ) : undefined
          }
        >
          {offboardSubmitPhase ? 'Offboarding…' : 'Confirm offboard'}
        </DesignButton>
      </div>
    </div>
  )
}

function ArkadeOffboardReady() {
  const exitFlow = useArkadeOffboardFlow()

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-6">
      <PageHeader title="Offboard" icon={ArkadeIcon} />
      <ArkadeOffboardContent exitFlow={exitFlow} />
    </div>
  )
}

export function ArkadeOffboardPage() {
  const networkMode = useWalletStore(selectCommittedNetworkMode)
  const arkadeLoadSnapshot = useArkadeLoadLifecycleSnapshot()

  if (!isArkadeActiveForNetworkMode(networkMode)) {
    return (
      <div className="mx-auto w-full max-w-md space-y-4">
        <PageHeader title="Offboard" icon={ArkadeIcon} />
        <DesignCardDescription>Arkade is not enabled for this network.</DesignCardDescription>
        <DesignButton type="button" appearance="secondary" asChild>
          <Link to="/wallet/management">Back to Management</Link>
        </DesignButton>
      </div>
    )
  }

  return (
    <ArkadeSessionGate
      loadPhase={arkadeLoadSnapshot.loadPhase}
      errorMessage={arkadeLoadSnapshot.errorMessage}
      networkMode={arkadeLoadSnapshot.networkMode}
    >
      <ArkadeOffboardReady />
    </ArkadeSessionGate>
  )
}
