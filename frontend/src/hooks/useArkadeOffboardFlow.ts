import { useEffect, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import {
  useArkadeBalanceQuery,
  useArkadeOffboardFeeQuery,
  useArkadeOffboardMutation,
  useHasPendingBatchIntent,
  useHasPendingBatchIntentKind,
  usePendingBatchIntents,
} from '@/hooks/useArkadeQueries'
import { parseCollaborativeExitAmountSats } from '@/lib/arkade/arkade-exit-utils'
import { useUniversalAmountEntry } from '@/lib/wallet/universal-amount'
import {
  ARKADE_INTENT_LIFECYCLE_PHASES,
  isIntentSubmitPhase,
  pendingIntentBannerPhase,
} from '@/lib/arkade/arkade-pending-batch-intent'
import {
  isOffboardInsufficientFundsError,
  isSignerRotationCooperativeExitBlocked,
} from '@/lib/arkade/arkade-offboard'
import { useWalletStore } from '@/stores/walletStore'

export function useArkadeOffboardFlow() {
  const navigate = useNavigate()
  const networkMode = useWalletStore((walletState) => walletState.networkMode)
  const currentAddress = useWalletStore((walletState) => walletState.currentAddress)
  const signerMigrationHint = useWalletStore((walletState) => walletState.arkadeSignerMigrationHint)
  const balanceQuery = useArkadeBalanceQuery()

  // The receive address is already known when this page opens. Starting from it
  // lets the fee quote run on the first render. Filling it in an effect changes
  // the query key after the quote has started, and that quote then stays on
  // "Loading…" until the amount is edited.
  const [collabDestination, setCollabDestination] = useState(currentAddress ?? '')
  const [collabAmountSats, setCollabAmountSats] = useState('')
  const amountEntry = useUniversalAmountEntry()

  const collabAmountParse = parseCollaborativeExitAmountSats(collabAmountSats, amountEntry)
  const collabAmountValid = collabAmountParse.ok
  const collabAmount = collabAmountParse.ok ? collabAmountParse.amountSats : undefined
  const collabAmountError = collabAmountParse.ok ? null : collabAmountParse.message

  const collaborativeFeeQuery = useArkadeOffboardFeeQuery({
    enabled: true,
    destinationAddress: collabDestination,
    amountSats: collabAmount,
  })
  const offboardMutation = useArkadeOffboardMutation()
  const pendingBatchIntents = usePendingBatchIntents()
  const hasPendingBatchIntent = useHasPendingBatchIntent()
  const hasPendingOffboard = useHasPendingBatchIntentKind('offboard')
  const hasProcessingCollaborativeExit = pendingBatchIntents.some(
    (intent) =>
      intent.kind === 'offboard' &&
      pendingIntentBannerPhase(intent) === ARKADE_INTENT_LIFECYCLE_PHASES.processing,
  )
  const offboardSubmitPhase = isIntentSubmitPhase({
    mutationPending: offboardMutation.isPending,
    pendingForAction: hasPendingOffboard,
  })

  useEffect(() => {
    if (currentAddress) {
      setCollabDestination(currentAddress)
    }
  }, [currentAddress])

  useEffect(() => {
    if (hasProcessingCollaborativeExit) {
      void navigate({ to: '/wallet/management' })
    }
  }, [hasProcessingCollaborativeExit, navigate])

  const offboardBlockedByRotation =
    isSignerRotationCooperativeExitBlocked(signerMigrationHint)
  const collaborativeFeeEstimate = collaborativeFeeQuery.data
  const offboardBlockedByFunds =
    collaborativeFeeEstimate != null &&
    isOffboardInsufficientFundsError(collaborativeFeeEstimate)

  const canOffboard =
    collabDestination.trim().length > 0 &&
    collabAmountValid &&
    !offboardMutation.isPending &&
    !offboardBlockedByRotation &&
    !offboardBlockedByFunds &&
    !hasPendingBatchIntent

  const handleOffboard = () => {
    if (!canOffboard) return
    offboardMutation.mutate(
      {
        destinationAddress: collabDestination.trim(),
        amountSats: collabAmount,
      },
      {
        onSuccess: () => {
          void navigate({ to: '/wallet/management' })
        },
      },
    )
  }

  return {
    networkMode,
    currentAddress,
    balanceQuery,
    collabDestination,
    setCollabDestination,
    collabAmountSats,
    setCollabAmountSats,
    collabAmount,
    collabAmountError,
    collaborativeFeeQuery,
    offboardMutation,
    offboardSubmitPhase,
    hasProcessingCollaborativeExit,
    canOffboard,
    offboardBlockedByRotation,
    offboardBlockedByFunds,
    handleOffboard,
  }
}
