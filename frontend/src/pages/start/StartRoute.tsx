import { useLayoutEffect } from 'react'
import { Navigate } from '@tanstack/react-router'
import { LoadingSpinner } from '@/components/LoadingSpinner'
import { useGuideCompletedAt } from '@/db/hooks'
import { INTRODUCTION_GUIDE_ID } from '@/db/guide-progress'
import {
  abandonIntroductionCompletionReadCanary,
  reportIntroductionCompletionReadCanary,
} from '@/db/introduction-completion-read-canary'
import { StartPage } from '@/pages/start/StartPage'
import { isWalletDatabaseAccessFailureClassified } from '@/stores/sqliteStorageAvailability'
import { useSqliteStorageAvailabilityStore } from '@/stores/sqliteStorageAvailabilityStore'

export function StartRoute() {
  const { isPending, isFetchedAfterMount, isError, error, data } = useGuideCompletedAt(
    INTRODUCTION_GUIDE_ID,
  )
  const walletDatabaseFailureClassified = useSqliteStorageAvailabilityStore((storageState) =>
    isWalletDatabaseAccessFailureClassified(storageState.availability),
  )

  useLayoutEffect(() => {
    reportIntroductionCompletionReadCanary({ isPending, isFetchedAfterMount, isError, error })
  }, [isPending, isFetchedAfterMount, isError, error])

  useLayoutEffect(() => abandonIntroductionCompletionReadCanary, [])

  if (isPending || (isError && !walletDatabaseFailureClassified)) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <LoadingSpinner text="Loading..." />
      </div>
    )
  }

  if (isError || data == null) {
    return <Navigate to="/guides/introduction" replace />
  }

  return <StartPage />
}
