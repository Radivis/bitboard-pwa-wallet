import { createFileRoute } from '@tanstack/react-router'
import { ArkadeOperatorInfoPage } from '@/pages/wallet/ArkadeOperatorInfoPage'

export const Route = createFileRoute('/wallet/arkade/operator-info')({
  component: ArkadeOperatorInfoPage,
})
