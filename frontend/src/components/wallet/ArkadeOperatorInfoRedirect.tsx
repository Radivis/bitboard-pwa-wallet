import { useLocation, useNavigate } from '@tanstack/react-router'
import { useEffect, useRef } from 'react'
import { useOperatorTrustStatusQuery } from '@/hooks/useArkadeQueries'

export const ARKADE_OPERATOR_INFO_PATH = '/wallet/arkade/operator-info'

export function ArkadeOperatorInfoRedirect() {
  const navigate = useNavigate()
  const pathname = useLocation({ select: (location) => location.pathname })
  const trustStatusQuery = useOperatorTrustStatusQuery()
  const redirectedPendingDigestRef = useRef<string | null>(null)
  const trustStatus = trustStatusQuery.data
  const operatorTrustPending = trustStatus?.operatorTrustPending === true
  const reviewingInAutonomous = trustStatus?.reviewingInAutonomous === true
  const pendingDigest = trustStatus?.pendingDigest

  useEffect(() => {
    if (!operatorTrustPending || reviewingInAutonomous) return
    if (pendingDigest == null || pendingDigest.length === 0) return
    if (redirectedPendingDigestRef.current === pendingDigest) return
    redirectedPendingDigestRef.current = pendingDigest
    if (pathname === ARKADE_OPERATOR_INFO_PATH) return
    void navigate({ to: ARKADE_OPERATOR_INFO_PATH })
  }, [navigate, operatorTrustPending, pathname, pendingDigest, reviewingInAutonomous])

  return null
}
