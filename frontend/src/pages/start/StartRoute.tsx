import { Navigate } from '@tanstack/react-router'
import { LoadingSpinner } from '@/components/LoadingSpinner'
import { useGuideCompletedAt } from '@/db'
import { INTRODUCTION_GUIDE_ID } from '@/db/guide-progress'
import { StartPage } from '@/pages/start/StartPage'

export function StartRoute() {
  const introductionCompletion = useGuideCompletedAt(INTRODUCTION_GUIDE_ID)

  if (introductionCompletion.isPending) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <LoadingSpinner text="Loading..." />
      </div>
    )
  }

  if (introductionCompletion.data == null) {
    return <Navigate to="/guides/introduction" replace />
  }

  return <StartPage />
}
