import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { LightningAddress } from '@getalby/lightning-tools/lnurl'
import { DesignButton } from '@/components/design/DesignButton'
import { DesignModal } from '@/components/design/DesignModal'
import { DialogDescription } from '@/components/ui/dialog'
import { isValidSendAmountSats } from '@/lib/wallet/send/send-amount-validation'
import { useLightningPayMutation } from '@/hooks/useLightningMutations'
import { useSendLightningBalances } from '@/hooks/useSendLightningBalances'
import {
  isLightningSupported,
  isValidBolt11Invoice,
  isLightningAddress,
  isLnurlPayDestination,
  bolt11NetworkModeFromPrefix,
  bolt11SignetFamilyConfirmationText,
  bolt11SignetFamilyNeedsConfirmation,
} from '@/lib/lightning/lightning-utils'
import { LnurlUnsupportedTagError } from '@/lib/lightning/lnurl-pay-errors'
import { resolveLnurlPayInvoice } from '@/lib/lightning/resolve-lnurl-pay-invoice'
import {
  canBuildLightningSend,
  getDecodedBolt11ForSend,
  isBolt11DecodeOk,
  isBolt11NetworkMismatch,
  bolt11SignetFamilyNeedsConfirmationForRecipient,
  isLightningSendMode as computeLightningSendMode,
  needsUserLightningAmount as computeNeedsUserLightningAmount,
  resolveLightningPayAmountSats,
  isSendRecipientFormatValid,
} from '@/lib/lightning/send-flow-validation'
import { msatsAmountNumberFromSatsExact, MAX_SATS_MSAT_AMOUNT_NUMBER } from '@/lib/wallet/bitcoin-utils'
import type { ConnectedLightningWallet } from '@/lib/lightning/lightning-backend-service'
import type { NetworkMode } from '@/stores/walletStore'

function invoiceNeedsSignetFamilyConfirmation(
  bolt11PaymentRequest: string,
  networkMode: NetworkMode,
): boolean {
  const invoiceNetworkMode = bolt11NetworkModeFromPrefix(bolt11PaymentRequest)
  if (invoiceNetworkMode == null) return false
  return bolt11SignetFamilyNeedsConfirmation(invoiceNetworkMode, networkMode)
}

export function useSendFlowLightning({
  isLightningEnabled,
  networkMode,
  activeWalletId,
  connectedLightningWallets,
  normalizedRecipient,
  amountSats,
  onchainAddressValid,
}: {
  isLightningEnabled: boolean
  networkMode: NetworkMode
  activeWalletId: number | null
  connectedLightningWallets: ConnectedLightningWallet[]
  normalizedRecipient: string
  amountSats: number
  onchainAddressValid?: boolean
}) {
  const lightningAvailable = isLightningEnabled && isLightningSupported(networkMode)
  const [isResolvingLightningPayee, setIsResolvingLightningPayee] =
    useState(false)

  const isLightningSendMode = useMemo(
    () => computeLightningSendMode(lightningAvailable, normalizedRecipient),
    [lightningAvailable, normalizedRecipient],
  )

  const {
    matchingLightningConnections,
    selectedLightningConnectionId,
    setSelectedLightningConnectionId,
    balanceQueries,
    selectedLightningWallet,
    selectedLnBalanceQuery,
    selectedLnBalanceSats,
    hasLightningWalletSelected,
  } = useSendLightningBalances({
    isLightningEnabled,
    networkMode,
    activeWalletId,
    connectedLightningWallets,
    isLightningSendMode,
  })

  const lightningPayMutation = useLightningPayMutation()
  const [signetFamilyInvoiceConfirmed, setSignetFamilyInvoiceConfirmed] = useState(false)
  const [pendingSignetFamilyInvoice, setPendingSignetFamilyInvoice] = useState<{
    bolt11: string
    walletId: number
    connectionId: string
  } | null>(null)

  useEffect(() => {
    setSignetFamilyInvoiceConfirmed(false)
    setPendingSignetFamilyInvoice(null)
  }, [normalizedRecipient, networkMode])

  const handleConfirmPendingSignetFamilyInvoice = useCallback(() => {
    if (!pendingSignetFamilyInvoice) return
    lightningPayMutation.mutate({
      bolt11: pendingSignetFamilyInvoice.bolt11,
      walletId: pendingSignetFamilyInvoice.walletId,
      connectionId: pendingSignetFamilyInvoice.connectionId,
    })
    setPendingSignetFamilyInvoice(null)
  }, [pendingSignetFamilyInvoice, lightningPayMutation])

  const handleCancelPendingSignetFamilyInvoice = useCallback(() => {
    setPendingSignetFamilyInvoice(null)
  }, [])

  const decodedBolt11 = useMemo(
    () => getDecodedBolt11ForSend(normalizedRecipient),
    [normalizedRecipient],
  )

  const bolt11NetworkMismatch = useMemo(
    () => isBolt11NetworkMismatch(normalizedRecipient, networkMode),
    [normalizedRecipient, networkMode],
  )

  const signetFamilyNeedsConfirmation = useMemo(
    () => bolt11SignetFamilyNeedsConfirmationForRecipient(normalizedRecipient, networkMode),
    [normalizedRecipient, networkMode],
  )

  const needsUserLightningAmount = useMemo(
    () =>
      computeNeedsUserLightningAmount({
        isLightningSendMode,
        normalizedRecipient,
        decodedBolt11,
      }),
    [isLightningSendMode, normalizedRecipient, decodedBolt11],
  )

  const lightningPayAmountSats = useMemo(
    () =>
      resolveLightningPayAmountSats({
        isLightningSendMode,
        normalizedRecipient,
        decodedBolt11,
        amountSats,
      }),
    [isLightningSendMode, normalizedRecipient, decodedBolt11, amountSats],
  )

  const bolt11DecodeOk = useMemo(
    () => isBolt11DecodeOk(normalizedRecipient, decodedBolt11),
    [normalizedRecipient, decodedBolt11],
  )

  const recipientFormatValid = useMemo(
    () =>
      isSendRecipientFormatValid({
        normalizedRecipient,
        networkMode,
        lightningAvailable,
        onchainAddressValid,
      }),
    [normalizedRecipient, networkMode, lightningAvailable, onchainAddressValid],
  )

  const lightningRecipientOk =
    !isLightningSendMode || matchingLightningConnections.length > 0

  const canBuildLightning = canBuildLightningSend({
    normalizedRecipient,
    amountSats,
    recipientFormatValid,
    isLightningSendMode,
    matchingLightningConnectionsCount: matchingLightningConnections.length,
    hasLightningWalletSelected,
    bolt11NetworkMismatch,
    signetFamilyNeedsConfirmation,
    signetFamilyInvoiceConfirmed,
    bolt11DecodeOk,
    needsUserLightningAmount,
    lightningPayAmountSats,
    selectedLnBalanceQuerySuccess: selectedLnBalanceQuery?.isSuccess === true,
    selectedLnBalanceSats,
    decodedBolt11,
  })

  const handleLightningAddressPay = useCallback(async () => {
    if (!selectedLightningWallet || !isValidSendAmountSats(amountSats)) return
    setIsResolvingLightningPayee(true)
    try {
      const recipientLightningAddress = new LightningAddress(normalizedRecipient)
      await recipientLightningAddress.fetch()
      const lud16Invoice = await recipientLightningAddress.requestInvoice({
        satoshi: amountSats,
      })
      const bolt11PaymentRequest = lud16Invoice.paymentRequest
      if (isBolt11NetworkMismatch(bolt11PaymentRequest, networkMode)) {
        toast.error(
          'This invoice is for a different network. Switch network in Settings.',
        )
        return
      }
      if (invoiceNeedsSignetFamilyConfirmation(bolt11PaymentRequest, networkMode)) {
        setPendingSignetFamilyInvoice({
          bolt11: bolt11PaymentRequest,
          walletId: selectedLightningWallet.walletId,
          connectionId: selectedLightningWallet.id,
        })
        return
      }
      lightningPayMutation.mutate({
        bolt11: bolt11PaymentRequest,
        walletId: selectedLightningWallet.walletId,
        connectionId: selectedLightningWallet.id,
      })
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Could not fetch Lightning invoice',
      )
    } finally {
      setIsResolvingLightningPayee(false)
    }
  }, [
    selectedLightningWallet,
    amountSats,
    normalizedRecipient,
    networkMode,
    lightningPayMutation,
  ])

  const handleLnurlPay = useCallback(async () => {
    if (!selectedLightningWallet || !isValidSendAmountSats(amountSats)) return
    setIsResolvingLightningPayee(true)
    try {
      const { bolt11: bolt11PaymentRequest } = await resolveLnurlPayInvoice({
        recipient: normalizedRecipient,
        amountSats,
      })
      if (isBolt11NetworkMismatch(bolt11PaymentRequest, networkMode)) {
        toast.error(
          'This invoice is for a different network. Switch network in Settings.',
        )
        return
      }
      if (invoiceNeedsSignetFamilyConfirmation(bolt11PaymentRequest, networkMode)) {
        setPendingSignetFamilyInvoice({
          bolt11: bolt11PaymentRequest,
          walletId: selectedLightningWallet.walletId,
          connectionId: selectedLightningWallet.id,
        })
        return
      }
      lightningPayMutation.mutate({
        bolt11: bolt11PaymentRequest,
        walletId: selectedLightningWallet.walletId,
        connectionId: selectedLightningWallet.id,
      })
    } catch (err) {
      if (err instanceof LnurlUnsupportedTagError) {
        toast.error(err.message)
        return
      }
      toast.error(
        err instanceof Error ? err.message : 'Could not fetch Lightning invoice',
      )
    } finally {
      setIsResolvingLightningPayee(false)
    }
  }, [
    selectedLightningWallet,
    amountSats,
    normalizedRecipient,
    networkMode,
    lightningPayMutation,
  ])

  const submitLightningPayment = useCallback(() => {
    if (isLightningAddress(normalizedRecipient)) {
      void handleLightningAddressPay()
      return
    }

    if (isLnurlPayDestination(normalizedRecipient)) {
      void handleLnurlPay()
      return
    }

    if (!selectedLightningWallet) {
      toast.error('Select a Lightning wallet to pay from.')
      return
    }

    if (!isValidBolt11Invoice(normalizedRecipient)) return

    const amountMsatsForAmountless =
      decodedBolt11 != null &&
      decodedBolt11.satoshi === 0 &&
      isValidSendAmountSats(amountSats) &&
      amountSats <= MAX_SATS_MSAT_AMOUNT_NUMBER
        ? msatsAmountNumberFromSatsExact(amountSats)
        : undefined

    lightningPayMutation.mutate({
      bolt11: normalizedRecipient,
      walletId: selectedLightningWallet.walletId,
      connectionId: selectedLightningWallet.id,
      ...(amountMsatsForAmountless != null
        ? { amountMsats: amountMsatsForAmountless }
        : {}),
    })
  }, [
    normalizedRecipient,
    selectedLightningWallet,
    decodedBolt11,
    amountSats,
    lightningPayMutation,
    handleLightningAddressPay,
    handleLnurlPay,
  ])

  return {
    lightningAvailable,
    isLightningSendMode,
    isResolvingLightningPayee,
    lightningPayMutation,
    matchingLightningConnections,
    selectedLightningConnectionId,
    setSelectedLightningConnectionId,
    balanceQueries,
    selectedLnBalanceQuery,
    selectedLnBalanceSats,
    hasLightningWalletSelected,
    decodedBolt11,
    bolt11NetworkMismatch,
    signetFamilyNeedsConfirmation,
    signetFamilyInvoiceConfirmed,
    setSignetFamilyInvoiceConfirmed,
    bolt11DecodeOk,
    needsUserLightningAmount,
    lightningPayAmountSats,
    lightningRecipientOk,
    recipientFormatValid,
    canBuildLightning,
    submitLightningPayment,
    resolvedSignetFamilyInvoiceModal: (
      <DesignModal
        isOpen={pendingSignetFamilyInvoice != null}
        onOpenChange={(isOpen) => {
          if (!isOpen) handleCancelPendingSignetFamilyInvoice()
        }}
        title="Confirm invoice network"
        onCancel={handleCancelPendingSignetFamilyInvoice}
        footer={(requestClose) => (
          <>
            <DesignButton
              type="button"
              appearance="secondary"
              onClick={requestClose}
              disabled={lightningPayMutation.isPending}
            >
              Cancel
            </DesignButton>
            <DesignButton
              type="button"
              onClick={handleConfirmPendingSignetFamilyInvoice}
              disabled={lightningPayMutation.isPending}
            >
              Confirm and pay
            </DesignButton>
          </>
        )}
      >
        <DialogDescription className="text-left">
          {bolt11SignetFamilyConfirmationText(networkMode)}
        </DialogDescription>
      </DesignModal>
    ),
  }
}
