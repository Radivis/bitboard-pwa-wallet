import { Copy, Loader2, QrCode, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import {
  BARK_RECEIVE_PAYMENT_COUNT_INFO_ID,
  BarkReceivePaymentCountInfomodeContent,
} from '@/components/bark/infomode/BarkReceivePaymentCountInfomodeContent'
import { InfomodeWrapper } from '@/components/infomode/InfomodeWrapper'
import { DesignBadge } from '@/components/design/DesignBadge'
import { DesignButton } from '@/components/design/DesignButton'
import {
  DesignCard,
  DesignCardContent,
  DesignCardHeader,
  DesignCardTitle,
} from '@/components/design/DesignCard'
import { LoadingSpinner } from '@/components/LoadingSpinner'
import { ReceiveQrCode } from '@/components/receive/ReceiveQrCode'
import { useBarkLoadLifecycleSnapshot } from '@/hooks/useBarkLoadLifecycleSnapshot'
import {
  useBarkReceiveAddressQuery,
  useBarkReceivePaymentCountQuery,
  useBarkRevealReceiveAddressMutation,
} from '@/hooks/useBarkReceiveQueries'
import { paymentsToAddressLabel, receiveButtonEmphasis } from '@/lib/wallet/receive-gap-surface'

export function BarkReceive() {
  const snapshot = useBarkLoadLifecycleSnapshot()
  const addressQuery = useBarkReceiveAddressQuery()
  const paymentCountQuery = useBarkReceivePaymentCountQuery()
  const revealMutation = useBarkRevealReceiveAddressMutation()

  const indexMissing = snapshot.loadPhase === 'loaded' && snapshot.receiveKeyIndex == null
  const address = addressQuery.data ?? ''
  const addressLoading =
    !indexMissing &&
    snapshot.loadPhase !== 'load-error' &&
    (snapshot.loadPhase === 'loading' ||
      addressQuery.isLoading ||
      (addressQuery.isFetching && address.length === 0))
  const showAddressError = indexMissing || snapshot.loadPhase === 'load-error' || addressQuery.isError
  const showPaymentCount =
    !showAddressError &&
    !addressLoading &&
    address.length > 0 &&
    typeof paymentCountQuery.data === 'number'
  const buttonEmphasis = receiveButtonEmphasis(
    typeof paymentCountQuery.data === 'number' ? paymentCountQuery.data : 0,
  )

  const handleCopy = async () => {
    if (!address) return
    try {
      await navigator.clipboard.writeText(address)
      toast.success('Bark address copied')
    } catch {
      toast.error('Failed to copy address')
    }
  }

  return (
    <>
      <DesignCard>
        <DesignCardHeader>
          <DesignCardTitle className="flex items-center gap-2">
            <QrCode className="h-5 w-5" />
            QR Code
          </DesignCardTitle>
        </DesignCardHeader>
        <DesignCardContent>
          <div className="flex flex-col items-center gap-4">
            {addressLoading ? (
              <LoadingSpinner text="Loading address…" />
            ) : showAddressError ? null : address ? (
              <ReceiveQrCode value={address} rail="bark" />
            ) : null}
          </div>
        </DesignCardContent>
      </DesignCard>

      <DesignCard>
        <DesignCardHeader>
          <DesignCardTitle>
            <InfomodeWrapper
              infoId="bark-receive-address"
              infoTitle="Bark receiving address"
              infoText="This is a Second public Signet Ark address (tark…). It is separate from your on-chain Bitcoin address and from Arkade. Showing it does not create a new one. Generate new address is the control that advances to the next Bark key."
              as="span"
            >
              Bark receiving address
            </InfomodeWrapper>
          </DesignCardTitle>
        </DesignCardHeader>
        <DesignCardContent className="space-y-3">
          {showAddressError ? (
            <p className="design-type-regular text-[var(--design-status-error-foreground)]">
              {snapshot.loadPhase === 'load-error' && snapshot.errorMessage
                ? snapshot.errorMessage
                : 'Could not load Bark address.'}
            </p>
          ) : (
            <div className="flex items-center gap-2">
              <DesignBadge
                data-testid="bark-receive-address"
                className="design-type-addresses min-w-0 flex-1 shrink justify-start truncate"
              >
                {addressLoading ? 'Loading…' : address || 'Loading…'}
              </DesignBadge>
              <DesignButton
                appearance={buttonEmphasis.copy}
                onClick={handleCopy}
                disabled={!address}
                aria-label="Copy address"
                icon={<Copy />}
              />
            </div>
          )}
          {showPaymentCount ? (
            <InfomodeWrapper
                  infoId={BARK_RECEIVE_PAYMENT_COUNT_INFO_ID}
              infoComponent={BarkReceivePaymentCountInfomodeContent}
              className="rounded-md"
            >
              <p data-testid="bark-receive-payment-count">
                {paymentsToAddressLabel(paymentCountQuery.data ?? 0)}
              </p>
            </InfomodeWrapper>
          ) : null}
          <DesignButton
            appearance={buttonEmphasis.generate}
            type="button"
            className="w-full"
            data-testid="bark-generate-new-address"
            disabled={
              revealMutation.isPending || !address || indexMissing || showAddressError
            }
            onClick={() => revealMutation.mutate()}
            icon={
              revealMutation.isPending ? (
                <Loader2 className="animate-spin" aria-hidden />
              ) : (
                <RefreshCw />
              )
            }
          >
            Generate New Address
          </DesignButton>
        </DesignCardContent>
      </DesignCard>
    </>
  )
}
