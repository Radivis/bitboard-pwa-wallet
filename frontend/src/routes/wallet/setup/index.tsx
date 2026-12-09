import { createFileRoute } from '@tanstack/react-router'
import { SetupWelcomePage } from '@/pages/setup/SetupWelcomePage'

export const Route = createFileRoute('/wallet/setup/')({
  component: SetupWelcomePage,
})
