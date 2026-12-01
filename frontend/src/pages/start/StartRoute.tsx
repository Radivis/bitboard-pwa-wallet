import { Navigate } from '@tanstack/react-router'
import { LoadingSpinner } from '@/components/LoadingSpinner'
import { useGuideCompletedAt } from '@/db'
import { INTRODUCTION_GUIDE_ID } from '@/db/guide-progress'
import { reportIntroductionCompletionReadCanary } from '@/db/introduction-completion-read-canary'
import { StartPage } from '@/pages/start/StartPage'

export function StartRoute() {
  const introductionCompletion = useGuideCompletedAt(INTRODUCTION_GUIDE_ID)
  reportIntroductionCompletionReadCanary(introductionCompletion)

  if (introductionCompletion.isPending) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <LoadingSpinner text="Loading..." />
      </div>
    )
  }

  if (introductionCompletion.isError || introductionCompletion.data == null) {
    return <Navigate to="/guides/introduction" replace />
  }

  return <StartPage />
}
