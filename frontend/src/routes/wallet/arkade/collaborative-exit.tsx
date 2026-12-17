import { createFileRoute, Navigate } from '@tanstack/react-router'

export const Route = createFileRoute('/wallet/arkade/collaborative-exit')({
  component: ArkadeCollaborativeExitRedirect,
})

function ArkadeCollaborativeExitRedirect() {
  return <Navigate to="/wallet/arkade/offboard" replace />
}
