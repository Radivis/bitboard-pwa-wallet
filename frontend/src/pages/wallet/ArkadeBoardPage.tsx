import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { Copy, ExternalLink, Loader2, Wallet } from 'lucide-react'
import { ArkadeIcon } from '@/components/icons/ArkadeIcon'
import { arkadeSessionBlockingScreen } from '@/components/arkade/arkade-session-blocking-screen'
import { ArkadeBoardingInfomodeContent } from '@/components/arkade/infomode/ArkadeBoardingInfomodeContent'
import { InfomodeWrapper } from '@/components/infomode/InfomodeWrapper'
import { PageHeader } from '@/components/PageHeader'
import { DesignButton } from '@/components/design/DesignButton'
import { DesignInput } from '@/components/design/DesignInput'
import {
  ARKADE_BOARDING_ADDRESS_INFOMODE,
  ARKADE_BOARD_STATUS_EXPIRED_INFOMODE,
  ARKADE_BOARD_STATUS_READY_INFOMODE,
  ARKADE_INFOMODE_IDS,
} from '@/lib/arkade/arkade-infomode'
import {
  DesignCard,
  DesignCardContent,
  DesignCardHeader,
  DesignCardTitle,
  DesignCardDescription,
} from '@/components/design/DesignCard'
import {
  useArkadeBoardingAddressQuery,
  useArkadeBoardingStatusQuery,
  useHasPendingOnchainBatchIntent,
  useArkadeOnboardMutation,
} from '@/hooks/useArkadeQueries'
import { useArkadeLoadLifecycleSnapshot } from '@/hooks/useArkadeLifecycleSnapshots'
import { ArkadePendingBatchIntentBanner } from '@/components/wallet/ArkadePendingBatchIntentBanner'
import { isArkadeActiveForNetworkMode } from '@/lib/arkade/arkade-utils'
import { isIntentSubmitPhase } from '@/lib/arkade/arkade-pending-batch-intent'
import { formatSats } from '@/lib/wallet/bitcoin-utils'
import { errorMessage } from '@/lib/shared/utils'
import { selectCommittedNetworkMode, useWalletStore } from '@/stores/walletStore'
import { toast } from 'sonner'

function boardingExplorerUrl(networkMode: string, address: string): string {
  if (networkMode === 'mutinynet') {
    return `https://mutinynet.com/address/${address}`
  }
  if (networkMode === 'signet') {
    return `https://mempool.space/signet/address/${address}`
  }
  if (networkMode === 'mainnet') {
    return `https://mempool.space/address/${address}`
  }
  return `https://mempool.space/testnet4/address/${address}`
}

export function ArkadeBoardPage() {
  const networkMode = useWalletStore(selectCommittedNetworkMode)
  const arkadeLoadSnapshot = useArkadeLoadLifecycleSnapshot()
  const onboardMutation = useArkadeOnboardMutation()
  const boardingQuery = useArkadeBoardingAddressQuery()
  const boardingStatusQuery = useArkadeBoardingStatusQuery({ pollWhileEmpty: true })
  const hasPendingOnchainBatchIntent = useHasPendingOnchainBatchIntent()
  const settleSubmitPhase = isIntentSubmitPhase({
    mutationPending: onboardMutation.isPending,
    pendingForAction: hasPendingOnchainBatchIntent,
  })
  const [copied, setCopied] = useState(false)

  if (!isArkadeActiveForNetworkMode(networkMode)) {
    return (
      <div className="space-y-4">
        <PageHeader title="Board" icon={ArkadeIcon} />
        <DesignCardDescription>Arkade is not enabled for this network.</DesignCardDescription>
        <DesignButton type="button" appearance="secondary" asChild>
          <Link to="/wallet">Back</Link>
        </DesignButton>
      </div>
    )
  }

  const sessionBlockingScreen = arkadeSessionBlockingScreen(
    arkadeLoadSnapshot.loadPhase,
    arkadeLoadSnapshot.errorMessage,
    false,
    arkadeLoadSnapshot.networkMode,
  )
  if (sessionBlockingScreen) {
    return sessionBlockingScreen
  }

  const boardingAddress =
    boardingQuery.data || boardingStatusQuery.data?.boardingAddress || ''
  const boardingStatus = boardingStatusQuery.data
  const showBoardingStatus = boardingStatus != null
  const showBoardingStatusChecking =
    !showBoardingStatus &&
    (boardingStatusQuery.isPending || boardingStatusQuery.isFetching)
  const boardingAddressLoading =
    boardingAddress.length === 0 && (boardingQuery.isPending || boardingQuery.isFetching)
  const boardingAddressError = boardingAddress.length === 0 && boardingQuery.isError

  const handleCopy = async () => {
    if (!boardingAddress) return
    await navigator.clipboard.writeText(boardingAddress)
    setCopied(true)
    toast.success('Boarding address copied')
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Board" icon={ArkadeIcon} />
      <DesignCard>
        <DesignCardHeader>
          <DesignCardTitle>
            <InfomodeWrapper
              infoId={ARKADE_INFOMODE_IDS.boardFlow}
              infoComponent={ArkadeBoardingInfomodeContent}
              as="span"
            >
              From on-chain to Arkade
            </InfomodeWrapper>
          </DesignCardTitle>
        </DesignCardHeader>
        <DesignCardContent className="design-type-regular space-y-4">
          <ArkadePendingBatchIntentBanner />
          <ol className="list-decimal space-y-2 pl-5">
            <li>Copy the boarding address below.</li>
            <li>
              Send Bitcoin from your{' '}
              <Link to="/wallet/send" className="text-link underline-offset-4 hover:underline">
                on-chain wallet
              </Link>{' '}
              to that address and wait for confirmation.
            </li>
            <li>Settle the boarding UTXO into Arkade (creates VTXOs).</li>
          </ol>

          {boardingAddressLoading ? (
            <DesignCardDescription>Loading boarding address…</DesignCardDescription>
          ) : boardingAddressError ? (
            <p className="text-[var(--design-status-error-foreground)]">
              Could not load boarding address
              {boardingQuery.error != null ? `: ${errorMessage(boardingQuery.error)}` : '.'} Unlock
              the wallet and check that Arkade is connected.
            </p>
          ) : (
            <>
              <InfomodeWrapper
                infoId={ARKADE_INFOMODE_IDS.boardingAddress}
                infoTitle={ARKADE_BOARDING_ADDRESS_INFOMODE.title}
                infoText={ARKADE_BOARDING_ADDRESS_INFOMODE.text}
              >
                <DesignInput
                  aria-label="Boarding address"
                  leadingIcon={Wallet}
                  readOnly
                  value={boardingAddress ?? ''}
                  data-testid="arkade-boarding-address"
                />
              </InfomodeWrapper>
              <div className="flex flex-wrap gap-2">
                <DesignButton
                  type="button"
                  appearance="secondary"
                  onClick={handleCopy}
                  disabled={!boardingAddress}
                  icon={<Copy aria-hidden />}
                >
                  {copied ? 'Copied' : 'Copy boarding address'}
                </DesignButton>
                {boardingAddress ? (
                  <DesignButton type="button" appearance="secondary" asChild>
                    <a
                      href={boardingExplorerUrl(networkMode, boardingAddress)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <ExternalLink className="h-4 w-4" aria-hidden />
                      View on explorer
                    </a>
                  </DesignButton>
                ) : null}
              </div>
            </>
          )}

          {showBoardingStatusChecking ? (
            <DesignCardDescription>Checking boarding UTXOs…</DesignCardDescription>
          ) : showBoardingStatus && boardingStatus ? (
            <DesignCard
              cornerSize="small"
              className="bg-[var(--design-elevation-2)]"
              data-testid="arkade-onchain-boarding-status"
            >
              {/* Elevation-2 fill on an elevation-1 card uses the elevation-1 shadow stack. */}
              <DesignCardHeader>
                <DesignCardTitle>On-chain boarding status</DesignCardTitle>
              </DesignCardHeader>
              <DesignCardContent className="design-type-regular gap-2">
                <ul className="space-y-1 text-muted-foreground">
                  <li>
                    <InfomodeWrapper
                      infoId={ARKADE_INFOMODE_IDS.boardStatusReady}
                      infoTitle={ARKADE_BOARD_STATUS_READY_INFOMODE.title}
                      infoText={ARKADE_BOARD_STATUS_READY_INFOMODE.text}
                      as="span"
                    >
                      Ready to settle:{' '}
                      <span className="design-type-addresses tabular-nums">
                        {formatSats(boardingStatus.spendableSats)}
                      </span>
                    </InfomodeWrapper>
                  </li>
                  <li>
                    Pending confirmation:{' '}
                    <span className="design-type-addresses tabular-nums">
                      {formatSats(boardingStatus.pendingSats)}
                    </span>
                  </li>
                  <li>
                    <InfomodeWrapper
                      infoId={ARKADE_INFOMODE_IDS.boardStatusExpired}
                      infoTitle={ARKADE_BOARD_STATUS_EXPIRED_INFOMODE.title}
                      infoText={ARKADE_BOARD_STATUS_EXPIRED_INFOMODE.text}
                      as="span"
                    >
                      Unilateral exit only:{' '}
                      <span className="design-type-addresses tabular-nums">
                        {formatSats(boardingStatus.expiredSats)}
                      </span>
                    </InfomodeWrapper>
                  </li>
                </ul>
                {boardingStatus.spendableSats === 0 &&
                boardingStatus.pendingSats === 0 &&
                boardingStatus.expiredSats === 0 ? (
                  <p className="text-muted-foreground">
                    No UTXOs detected at this boarding address yet. Confirm the send used the address
                    above, not your regular on-chain receive address.
                  </p>
                ) : null}
              </DesignCardContent>
            </DesignCard>
          ) : null}

          <DesignButton
            type="button"
            disabled={
              onboardMutation.isPending || !boardingAddress || hasPendingOnchainBatchIntent
            }
            onClick={() => onboardMutation.mutate()}
            icon={
              settleSubmitPhase ? <Loader2 className="animate-spin" aria-hidden /> : undefined
            }
          >
            {settleSubmitPhase ? 'Settling…' : 'Settle boarding UTXO'}
          </DesignButton>
        </DesignCardContent>
      </DesignCard>
    </div>
  )
}
