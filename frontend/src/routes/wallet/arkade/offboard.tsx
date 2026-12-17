import { createFileRoute } from '@tanstack/react-router'
import { ArkadeOffboardPage } from '@/pages/wallet/ArkadeOffboardPage'

export const Route = createFileRoute('/wallet/arkade/offboard')({
  component: ArkadeOffboardPage,
})
