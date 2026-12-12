import type { ComponentProps } from 'react'
import { useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowUpRight, ScanQrCode, Wallet } from 'lucide-react'
import { InfomodeWrapper } from '@/components/infomode/InfomodeWrapper'
import { PageHeader } from '@/components/PageHeader'
import {
  ARKADE_INFOMODE_IDS,
  ARKADE_SEND_PAYMENT_INFOMODE,
} from '@/lib/arkade/arkade-infomode'
import { SendLightningWalletPicker } from '@/components/wallet/send/SendLightningWalletPicker'
import { SendOnChainFeeSection } from '@/components/wallet/send/SendOnChainFeeSection'
import { DesignBanner } from '@/components/design/DesignBanner'
import { DesignButton } from '@/components/design/DesignButton'
import {
  DesignCard,
  DesignCardContent,
  DesignCardHeader,
  DesignCardTitle,
  DesignCardDescription,
} from '@/components/design/DesignCard'
import { DesignCheckbox } from '@/components/design/DesignCheckbox'
import { DesignInput, type InputNotification } from '@/components/design/DesignInput'
import { Label } from '@/components/ui/label'
import { LoadingSpinner } from '@/components/LoadingSpinner'
import { NETWORK_LABELS, type NetworkMode } from '@/stores/walletStore'
import { MAX_BOLT11_PAYMENT_REQUEST_LENGTH } from '@/lib/lightning/lightning-input-limits'
import { isLightningPayloadLengthOk } from '@/lib/lightning/send-flow-validation'
import {
  sendRecipientFieldLabel,
  sendRecipientFormatErrorMessage,
  sendRecipientPlaceholder,
} from '@/lib/bark/send-flow-validation'
import { UniversalAmountInput } from '@/components/UniversalAmountInput'
import {
  bolt11SignetFamilyConfirmationText,
  isValidBolt11Invoice,
} from '@/lib/lightning/lightning-utils'
import type { SendAmountUnit } from '@/stores/sendStore'
import { BitcoinUnitSelect } from '@/components/BitcoinUnitSelect'
import { RecipientQrScanModal } from '@/components/wallet/send/RecipientQrScanModal'
import { BitcoinFiatDenominationSwitch } from '@/components/BitcoinFiatDenominationSwitch'
import { FiatBtcAmountDisplay } from '@/components/FiatBtcAmountDisplay'
import type { FiatCurrencyCode } from '@/lib/fiat/supported-fiat-currencies'
import { isUsableBtcSpotPriceInFiat } from '@/lib/fiat/is-usable-btc-spot-price-in-fiat'

type LightningWalletPickerProps = ComponentProps<typeof SendLightningWalletPicker>

type LightningBalanceQuerySlice = {
  isPending: boolean
  isSuccess: boolean
}

type DecodedBolt11ForMemo = {
  description?: string | null
} | null

function recipientFieldNotifications(fields: {
  recipient: string
  recipientFormatValid: boolean
  onchainAddressCheckPending: boolean | undefined
  isLightningSendMode: boolean
  isArkadeSendMode: boolean
  barkAvailable: boolean
  arkadeAvailable: boolean
  lightningAvailable: boolean
  networkMode: NetworkMode
  lightningRecipientOk: boolean
  hasAnyLightningConnection: boolean
  normalizedRecipient: string
  bolt11NetworkMismatch: boolean
  bolt11DecodeOk: boolean
}): InputNotification[] {
  const notifications: InputNotification[] = []
  if (fields.recipient && !fields.recipientFormatValid && !fields.onchainAddressCheckPending) {
    notifications.push({
      type: 'error',
      message: sendRecipientFormatErrorMessage({
        isLightningSendMode: fields.isLightningSendMode,
        isArkadeSendMode: fields.isArkadeSendMode,
        barkAvailable: fields.barkAvailable,
        arkadeAvailable: fields.arkadeAvailable,
        lightningAvailable: fields.lightningAvailable,
        networkMode: fields.networkMode,
      }),
    })
  }
  if (fields.recipient && fields.isLightningSendMode && !fields.lightningRecipientOk) {
    notifications.push({
      type: 'warning',
      message: fields.hasAnyLightningConnection ? (
        <>
          No Lightning wallet for {NETWORK_LABELS[fields.networkMode]}. Connect one for this
          network in{' '}
          <Link to="/wallet/management" className="underline">
            Management
          </Link>
          .
        </>
      ) : (
        <>
          No Lightning wallet connected. Connect one in{' '}
          <Link to="/wallet/management" className="underline">
            Management
          </Link>
          .
        </>
      ),
    })
  }
  if (
    fields.isLightningSendMode &&
    isValidBolt11Invoice(fields.normalizedRecipient) &&
    fields.bolt11NetworkMismatch
  ) {
    notifications.push({
      type: 'warning',
      message: (
        <>
          This invoice is for a different Bitcoin network than your current mode. Switch network
          in{' '}
          <Link to="/settings" className="design-type-emphasis underline">
            Settings
          </Link>
          .
        </>
      ),
    })
  }
  if (
    fields.isLightningSendMode &&
    isValidBolt11Invoice(fields.normalizedRecipient) &&
    !fields.bolt11DecodeOk
  ) {
    notifications.push({
      type: 'error',
      message: 'Could not read this BOLT11 invoice. Check the payment request and try again.',
    })
  }
  if (fields.isLightningSendMode && !isLightningPayloadLengthOk(fields.normalizedRecipient)) {
    notifications.push({
      type: 'error',
      message: `Payment request is too long (${MAX_BOLT11_PAYMENT_REQUEST_LENGTH} characters max).`,
    })
  }
  return notifications
}

export function SendTransactionEntryCard({
  pageTitle,
  cardTitle,
  submitLabel,
  isLightningSendMode,
  isBarkSendMode,
  isArkadeSendMode,
  barkAvailable,
  barkSpendableSats,
  barkBalanceLoading,
  arkadeAvailable,
  arkadeBalanceSats,
  arkadeBalanceLoading,
  networkMode,
  recipient,
  onRecipientChange,
  recipientFormatValid,
  onchainAddressCheckPending = false,
  lightningAvailable,
  hasAnyLightningConnection,
  lightningRecipientOk,
  normalizedRecipient,
  bolt11NetworkMismatch,
  signetFamilyNeedsConfirmation,
  signetFamilyInvoiceConfirmed,
  onSignetFamilyInvoiceConfirmedChange,
  bolt11DecodeOk,
  matchingLightningConnections,
  balanceQueries,
  selectedLightningConnectionId,
  onSelectLightningConnection,
  decodedBolt11,
  needsUserLightningAmount,
  amountUnit,
  onAmountUnitChange,
  amount,
  onAmountChange,
  lightningPayAmountSats,
  selectedLnBalanceQuery,
  selectedLnBalanceSats,
  confirmedBalance,
  isLabWithNoBalance,
  feePresetSelection,
  presetSatPerVbByLabel,
  feeEstimatesRefreshing,
  customFeeRate,
  useCustomFee,
  onSelectFeePreset,
  onCustomFeeRateChange,
  onUseCustomFeeChange,
  isPending,
  buildOrLabPreparing,
  canBuild,
  onSubmitBuild,
  onApplyScannedPayload,
  mainnetFiatMode,
  defaultFiatCurrency,
  btcPriceInFiat,
  fiatRatesLoading,
  onFiatModeUserToggle,
}: {
  pageTitle: string
  cardTitle: string
  submitLabel: string
  isLightningSendMode: boolean
  isBarkSendMode: boolean
  isArkadeSendMode: boolean
  barkAvailable: boolean
  barkSpendableSats: number | null
  barkBalanceLoading: boolean
  arkadeAvailable: boolean
  arkadeBalanceSats: number | undefined
  arkadeBalanceLoading: boolean
  networkMode: NetworkMode
  recipient: string
  onRecipientChange: (value: string) => void
  recipientFormatValid: boolean
  onchainAddressCheckPending?: boolean
  lightningAvailable: boolean
  hasAnyLightningConnection: boolean
  lightningRecipientOk: boolean
  normalizedRecipient: string
  bolt11NetworkMismatch: boolean
  signetFamilyNeedsConfirmation: boolean
  signetFamilyInvoiceConfirmed: boolean
  onSignetFamilyInvoiceConfirmedChange: (confirmed: boolean) => void
  bolt11DecodeOk: boolean
  matchingLightningConnections: LightningWalletPickerProps['connectedLightningWallets']
  balanceQueries: LightningWalletPickerProps['balanceQueries']
  selectedLightningConnectionId: string | null
  onSelectLightningConnection: (id: string) => void
  decodedBolt11: DecodedBolt11ForMemo
  needsUserLightningAmount: boolean
  amountUnit: SendAmountUnit
  onAmountUnitChange: (unit: SendAmountUnit) => void
  amount: string
  onAmountChange: (value: string, opts: { fromUser: boolean }) => void
  lightningPayAmountSats: number
  selectedLnBalanceQuery: LightningBalanceQuerySlice | null | undefined
  selectedLnBalanceSats: number | undefined
  confirmedBalance: number
  isLabWithNoBalance: boolean
  feePresetSelection: import('@/lib/esplora/esplora-fee-estimates').SendFeePresetLabel
  presetSatPerVbByLabel: Record<
    import('@/lib/esplora/esplora-fee-estimates').SendFeePresetLabel,
    number
  >
  feeEstimatesRefreshing: boolean
  customFeeRate: string
  useCustomFee: boolean
  onSelectFeePreset: (
    preset: import('@/lib/esplora/esplora-fee-estimates').SendFeePresetLabel,
    rateSatPerVb: number,
  ) => void
  onCustomFeeRateChange: (customFeeRate: string) => void
  onUseCustomFeeChange: (useCustomFee: boolean) => void
  isPending: boolean
  buildOrLabPreparing: boolean
  canBuild: boolean
  onSubmitBuild: () => void | Promise<void>
  onApplyScannedPayload: (raw: string) => void
  /** Mainnet && persisted fiat denomination mode. */
  mainnetFiatMode: boolean
  defaultFiatCurrency: FiatCurrencyCode
  btcPriceInFiat: number | null | undefined
  fiatRatesLoading: boolean
  onFiatModeUserToggle?: (nextFiatMode: boolean) => void
}) {
  const [recipientScanOpen, setRecipientScanOpen] = useState(false)
  const submitInFlightRef = useRef(false)
  const hasUsableFiatSpot = isUsableBtcSpotPriceInFiat(btcPriceInFiat)
  const showSubmitSpinner =
    buildOrLabPreparing ||
    (isPending && (isBarkSendMode || isArkadeSendMode || isLightningSendMode))

  const arkadeSpendableSats = arkadeBalanceSats ?? 0
  const hideEditableAmountForZeroMainnet =
    networkMode === 'mainnet' &&
    !isLabWithNoBalance &&
    ((!isLightningSendMode &&
      !isBarkSendMode &&
      !isArkadeSendMode &&
      confirmedBalance <= 0) ||
      (isBarkSendMode && !barkBalanceLoading && (barkSpendableSats ?? 0) <= 0) ||
      (isArkadeSendMode && !arkadeBalanceLoading && arkadeSpendableSats <= 0) ||
      (isLightningSendMode &&
        needsUserLightningAmount &&
        selectedLnBalanceQuery?.isSuccess === true &&
        (selectedLnBalanceSats ?? 0) <= 0))

  const showMainnetZeroBalanceWarning =
    hideEditableAmountForZeroMainnet &&
    (needsUserLightningAmount ||
      (!isLightningSendMode && !isBarkSendMode && !isArkadeSendMode) ||
      isBarkSendMode ||
      isArkadeSendMode)

  const showBip11WithZeroBalance =
    hideEditableAmountForZeroMainnet &&
    isLightningSendMode &&
    !needsUserLightningAmount
  const recipientNotifications = recipientFieldNotifications({
    recipient,
    recipientFormatValid,
    onchainAddressCheckPending,
    isLightningSendMode,
    isArkadeSendMode,
    barkAvailable,
    arkadeAvailable,
    lightningAvailable,
    networkMode,
    lightningRecipientOk,
    hasAnyLightningConnection,
    normalizedRecipient,
    bolt11NetworkMismatch,
    bolt11DecodeOk,
  })
  const showLabNoBalanceWarning =
    isLabWithNoBalance && !isLightningSendMode && !isBarkSendMode && !isArkadeSendMode

  const showFiatLayout = mainnetFiatMode && hasUsableFiatSpot

  function spendableAmountRows(balanceSats: number) {
    return (
      <FiatBtcAmountDisplay
        amountSats={balanceSats}
        showFiatLayout={showFiatLayout}
        btcPriceInFiat={btcPriceInFiat}
        currency={defaultFiatCurrency}
        isDetail
        rateLoading={fiatRatesLoading}
        className="inline text-muted-foreground"
      />
    )
  }

  return (
    <div className="space-y-6">
      <PageHeader title={pageTitle} icon={ArrowUpRight} />

      {networkMode === 'mainnet' ? (
        <BitcoinFiatDenominationSwitch
          disabled={isPending}
          onFiatModeChange={onFiatModeUserToggle}
        />
      ) : null}

      <DesignCard>
        <DesignCardHeader>
          <DesignCardTitle className="flex items-center gap-2">
            <ArrowUpRight className="h-5 w-5" />
            {isArkadeSendMode ? (
              <InfomodeWrapper
                infoId={ARKADE_INFOMODE_IDS.sendPayment}
                infoTitle={ARKADE_SEND_PAYMENT_INFOMODE.title}
                infoText={ARKADE_SEND_PAYMENT_INFOMODE.text}
                as="span"
              >
                {cardTitle}
              </InfomodeWrapper>
            ) : (
              cardTitle
            )}
          </DesignCardTitle>
        </DesignCardHeader>
        <DesignCardContent>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault()
              if (!canBuild || isPending || submitInFlightRef.current) return
              submitInFlightRef.current = true
              void Promise.resolve(onSubmitBuild()).finally(() => {
                submitInFlightRef.current = false
              })
            }}
          >
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label htmlFor="recipient-address">
                  {sendRecipientFieldLabel({
                    isLightningSendMode,
                    isBarkSendMode,
                    isArkadeSendMode,
                  })}
                </Label>
                <DesignButton
                  type="button"
                  appearance="secondary"
                  className="shrink-0"
                  disabled={isPending}
                  onClick={() => setRecipientScanOpen(true)}
                  icon={<ScanQrCode aria-hidden />}
                >
                  Scan QR code
                </DesignButton>
              </div>
              <DesignInput
                id="recipient-address"
                leadingIcon={Wallet}
                value={recipient}
                onChange={(e) => onRecipientChange(e.target.value)}
                placeholder={sendRecipientPlaceholder({
                  isBarkSendMode,
                  isArkadeSendMode,
                  lightningAvailable,
                  arkadeAvailable,
                  barkAvailable,
                  networkMode,
                })}
                disabled={isPending}
                notifications={recipientNotifications}
              />
              {isLightningSendMode &&
                signetFamilyNeedsConfirmation &&
                !bolt11NetworkMismatch && (
                  <DesignCard elevation={2} cornerSize="small" className="flex-row items-center gap-3 p-3">
                    <DesignCheckbox
                      id="bolt11-signet-family-confirm"
                      checked={signetFamilyInvoiceConfirmed}
                      onChange={(event) =>
                        onSignetFamilyInvoiceConfirmedChange(event.target.checked)
                      }
                    />
                    <Label
                      htmlFor="bolt11-signet-family-confirm"
                      className="design-type-regular cursor-pointer"
                    >
                      {bolt11SignetFamilyConfirmationText(networkMode)}
                    </Label>
                  </DesignCard>
                )}
            </div>

            <RecipientQrScanModal
              isOpen={recipientScanOpen}
              onOpenChange={setRecipientScanOpen}
              onScanned={onApplyScannedPayload}
            />

            {isLightningSendMode && (
              <SendLightningWalletPicker
                connectedLightningWallets={matchingLightningConnections}
                balanceQueries={balanceQueries}
                selectedConnectionId={selectedLightningConnectionId}
                onSelectConnection={onSelectLightningConnection}
                disabled={isPending}
              />
            )}

            {isLightningSendMode &&
              decodedBolt11?.description != null &&
              decodedBolt11.description.length > 0 && (
                <DesignCardDescription>
                  <span className="design-type-emphasis">Memo: </span>
                  {decodedBolt11.description}
                </DesignCardDescription>
              )}

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label htmlFor="send-amount">
                  {needsUserLightningAmount
                    ? 'Amount'
                    : isLightningSendMode && !needsUserLightningAmount
                      ? 'Amount (from invoice)'
                      : 'Amount'}
                </Label>
                {(needsUserLightningAmount ||
                  (!isLightningSendMode && !isBarkSendMode && !isArkadeSendMode) ||
                  isBarkSendMode) &&
                  !mainnetFiatMode && (
                    <BitcoinUnitSelect
                      value={amountUnit}
                      onChange={onAmountUnitChange}
                      disabled={isPending}
                      aria-label="Unit for amount entry"
                    />
                  )}
              </div>

              {showMainnetZeroBalanceWarning ? (
                <DesignBanner
                  role="alert"
                  status="warning"
                  title="No spendable balance"
                  description="You cannot send on this network until you have funds. Receive Bitcoin first, then enter an amount here."
                />
              ) : isLightningSendMode && !needsUserLightningAmount ? (
                <DesignCard
                  elevation={2}
                  cornerSize="small"
                  className="design-type-regular gap-2 px-3 py-2 tabular-nums"
                >
                  <FiatBtcAmountDisplay
                    amountSats={lightningPayAmountSats}
                    showFiatLayout={showFiatLayout}
                    btcPriceInFiat={btcPriceInFiat}
                    currency={defaultFiatCurrency}
                    isDetail
                    size="sm"
                    rateLoading={fiatRatesLoading}
                  />
                  {showBip11WithZeroBalance ? (
                    <DesignBanner
                      role="alert"
                      status="warning"
                      className="mt-2"
                      title="Not enough balance to pay this invoice. Fund your wallet first."
                    />
                  ) : null}
                </DesignCard>
              ) : (
                <UniversalAmountInput
                  id="send-amount"
                  bitcoinUnit={amountUnit}
                  value={amount}
                  onChange={(nextAmount) =>
                    onAmountChange(nextAmount, { fromUser: true })
                  }
                  disabled={isPending}
                  notifications={
                    showLabNoBalanceWarning
                      ? [
                          {
                            type: 'warning',
                            message:
                              'No balance. Mine blocks or make a transaction to your wallet in the lab.',
                          },
                        ]
                      : undefined
                  }
                />
              )}
              <DesignCardDescription>
                {isLightningSendMode ? (
                  <>
                    Lightning wallet:{' '}
                    {selectedLnBalanceQuery?.isPending ? (
                      'Loading balance…'
                    ) : selectedLnBalanceQuery?.isSuccess ? (
                      spendableAmountRows(selectedLnBalanceSats ?? 0)
                    ) : (
                      '—'
                    )}
                  </>
                ) : isBarkSendMode ? (
                  <>
                    Bark balance:{' '}
                    <span data-testid="send-bark-balance">
                      {barkBalanceLoading ? (
                        'Loading balance…'
                      ) : barkSpendableSats == null ? (
                        'Sync Bark before sending'
                      ) : (
                        spendableAmountRows(barkSpendableSats)
                      )}
                    </span>
                  </>
                ) : isArkadeSendMode ? (
                  <>
                    Arkade balance:{' '}
                    {arkadeBalanceLoading ? (
                      'Loading balance…'
                    ) : (
                      spendableAmountRows(arkadeSpendableSats)
                    )}
                  </>
                ) : (
                  <>
                    Available: {spendableAmountRows(confirmedBalance)}
                  </>
                )}
              </DesignCardDescription>
            </div>

            {!isLightningSendMode && !isBarkSendMode && !isArkadeSendMode && (
              <SendOnChainFeeSection
                feePresetSelection={feePresetSelection}
                presetSatPerVbByLabel={presetSatPerVbByLabel}
                feeEstimatesRefreshing={feeEstimatesRefreshing}
                customFeeRate={customFeeRate}
                useCustomFee={useCustomFee}
                isPending={isPending}
                onSelectPreset={onSelectFeePreset}
                setCustomFeeRate={onCustomFeeRateChange}
                onSelectCustomMode={() => onUseCustomFeeChange(true)}
              />
            )}

            {showSubmitSpinner ? (
              <LoadingSpinner
                text={
                  isBarkSendMode
                    ? 'Sending Bark payment...'
                    : isArkadeSendMode
                      ? 'Sending Arkade payment...'
                      : isLightningSendMode
                      ? 'Sending Lightning payment...'
                      : networkMode === 'lab'
                        ? 'Preparing transaction...'
                        : 'Building transaction...'
                }
              />
            ) : (
              <DesignButton type="submit" className="w-full" disabled={!canBuild || isPending}>
                {submitLabel}
              </DesignButton>
            )}
          </form>
        </DesignCardContent>
      </DesignCard>
    </div>
  )
}
