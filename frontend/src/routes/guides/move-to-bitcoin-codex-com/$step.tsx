import { createFileRoute, Navigate } from '@tanstack/react-router'
import { MoveToBitcoinCodexGuideStepPage } from '@/pages/guides/MoveToBitcoinCodexGuideStepPage'
import { parseMoveToBitcoinCodexGuideStep } from '@/pages/guides/move-to-bitcoin-codex-guide'

export const Route = createFileRoute('/guides/move-to-bitcoin-codex-com/$step')({
  component: MoveToBitcoinCodexGuideStepRoute,
})

function MoveToBitcoinCodexGuideStepRoute() {
  const { step } = Route.useParams()
  const stepNumber = parseMoveToBitcoinCodexGuideStep(step)
  if (stepNumber === null) {
    return (
      <Navigate to="/guides/move-to-bitcoin-codex-com/$step" params={{ step: '1' }} replace />
    )
  }
  return <MoveToBitcoinCodexGuideStepPage step={stepNumber} />
}
