import { DesignBanner } from '@/components/design/DesignBanner'
import { useOperatorTrustStatusQuery } from '@/hooks/useArkadeQueries'
import { ARKADE_OPERATOR_INFO_PATH } from '@/components/wallet/ArkadeOperatorInfoRedirect'

const OPERATOR_INFO_NOTICE_LINK = {
  label: 'Review operator info',
  to: ARKADE_OPERATOR_INFO_PATH,
  testId: 'arkade-operator-info-notice-link',
} as const

export function ArkadeOperatorTrustGate() {
  const trustStatusQuery = useOperatorTrustStatusQuery()
  const trustStatus = trustStatusQuery.data
  if (trustStatus?.operatorTrustPending !== true) return null

  if (trustStatus.reviewingInAutonomous === true) {
    return (
      <DesignBanner
        role="status"
        status="warning"
        data-testid="arkade-operator-trust-review-banner"
        title="Operator configuration review in progress"
        description="Autonomous mode is active with your last trusted operator settings. Open operator info to compare the versions or accept the ASP changes when you are ready to resume regular sync."
        primaryAction={OPERATOR_INFO_NOTICE_LINK}
      />
    )
  }

  return (
    <DesignBanner
      role="status"
      status="warning"
      data-testid="arkade-operator-trust-pending-banner"
      title="Operator configuration changed"
      description="Your Arkade service provider published new operator terms or configuration. Bitcoin Codex does not save operator data while the change is unreviewed. Open operator info to compare it with the configuration you trusted."
      primaryAction={OPERATOR_INFO_NOTICE_LINK}
    />
  )
}
