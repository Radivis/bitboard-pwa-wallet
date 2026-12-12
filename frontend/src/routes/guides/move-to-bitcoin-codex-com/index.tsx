import { createFileRoute, Navigate } from '@tanstack/react-router'

export const Route = createFileRoute('/guides/move-to-bitcoin-codex-com/')({
  component: MoveToBitcoinCodexGuideIndexRoute,
})

function MoveToBitcoinCodexGuideIndexRoute() {
  return (
    <Navigate to="/guides/move-to-bitcoin-codex-com/$step" params={{ step: '1' }} replace />
  )
}
