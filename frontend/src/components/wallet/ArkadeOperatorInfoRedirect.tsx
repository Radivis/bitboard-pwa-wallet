import { useNavigate } from '@tanstack/react-router'
import { Loader2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { DesignButton } from '@/components/design/DesignButton'
import { DesignModal } from '@/components/design/DesignModal'
import { useOperatorTrustStatusQuery, useReviewOperatorConfigInAutonomousMutation } from '@/hooks/useArkadeQueries'

export const ARKADE_OPERATOR_INFO_PATH = '/wallet/arkade/operator-info'

export function ArkadeOperatorInfoReviewModal() {
  const navigate = useNavigate()
  const trustStatusQuery = useOperatorTrustStatusQuery()
  const reviewMutation = useReviewOperatorConfigInAutonomousMutation()
  const reviewMutate = reviewMutation.mutate
  const requestedDigestRef = useRef<string | null>(null)
  const [acknowledgedDigest, setAcknowledgedDigest] = useState<string | null>(null)
  const [failedEnterDigest, setFailedEnterDigest] = useState<string | null>(null)
  const [latchedDigest, setLatchedDigest] = useState<string | null>(null)
  const [digestAlreadyReviewingOnArrival, setDigestAlreadyReviewingOnArrival] = useState<
    string | null
  >(null)

  const trustStatus = trustStatusQuery.data
  const reviewingInAutonomous = trustStatus?.reviewingInAutonomous === true
  const pendingDigest =
    trustStatus?.operatorTrustPending === true &&
    trustStatus.pendingDigest != null &&
    trustStatus.pendingDigest.length > 0
      ? trustStatus.pendingDigest
      : null

  const arrivingAlreadyReviewing =
    pendingDigest != null &&
    reviewingInAutonomous &&
    latchedDigest == null &&
    acknowledgedDigest == null &&
    digestAlreadyReviewingOnArrival == null

  if (arrivingAlreadyReviewing) {
    setDigestAlreadyReviewingOnArrival(pendingDigest)
  }

  const enterAutonomousFailed =
    reviewMutation.isError &&
    pendingDigest != null &&
    (failedEnterDigest === pendingDigest || requestedDigestRef.current === pendingDigest)
  // Close without acknowledging, and forget the attempt so the next open enters again.
  if (enterAutonomousFailed && requestedDigestRef.current === pendingDigest) {
    requestedDigestRef.current = null
    if (failedEnterDigest !== pendingDigest) setFailedEnterDigest(pendingDigest)
  }

  const skippedBecauseAlreadyReviewing =
    arrivingAlreadyReviewing || digestAlreadyReviewingOnArrival === pendingDigest
  const isOpen =
    pendingDigest != null &&
    acknowledgedDigest !== pendingDigest &&
    !skippedBecauseAlreadyReviewing &&
    !enterAutonomousFailed

  if (isOpen && latchedDigest !== pendingDigest) {
    setLatchedDigest(pendingDigest)
  }

  useEffect(() => {
    if (!isOpen || pendingDigest == null) return
    if (requestedDigestRef.current === pendingDigest) return
    requestedDigestRef.current = pendingDigest
    reviewMutate()
  }, [isOpen, pendingDigest, reviewMutate])

  const reviewChangesDisabled = !reviewingInAutonomous

  function reviewChanges() {
    if (!reviewingInAutonomous) return
    if (pendingDigest != null) {
      setAcknowledgedDigest(pendingDigest)
    }
    setLatchedDigest(null)
    void navigate({ to: ARKADE_OPERATOR_INFO_PATH })
  }

  return (
    <DesignModal
      isOpen={isOpen}
      onOpenChange={() => {}}
      onCancel={() => {}}
      isBlockDismissed
      isCloseButtonHidden
      title="Operator configuration changed"
      footer={
        <DesignButton
          type="button"
          autoFocus={isOpen && !reviewChangesDisabled}
          disabled={reviewChangesDisabled}
          onClick={reviewChanges}
          icon={
            reviewMutation.isPending && !reviewingInAutonomous ? (
              <Loader2 className="animate-spin" aria-hidden />
            ) : undefined
          }
        >
          Review changes
        </DesignButton>
      }
    >
      <ul className="design-type-regular list-disc space-y-2 pl-5">
        <li>The Arkade operator changed its rules. Review of those changes is pending.</li>
        <li>Arkade requires the Arkade operator for co-signing transactions.</li>
        <li>
          Without the operator&apos;s collaboration, unilateral exit is still possible, but it is
          costly in transaction fees.
        </li>
        <li>Bitcoin Codex has switched to autonomous mode as a safety measure.</li>
        <li>
          In autonomous mode there is no communication between Bitcoin Codex and the Arkade
          operator, so sync and Arkade transactions are disabled.
        </li>
        <li>Autonomous mode remains active until the new operator changes are accepted.</li>
      </ul>
    </DesignModal>
  )
}
