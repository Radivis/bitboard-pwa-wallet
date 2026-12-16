import { createFileRoute } from '@tanstack/react-router'
import { PrivacyPolicyChangesPage } from '@/pages/privacy/PrivacyPolicyChangesPage'

export const Route = createFileRoute('/privacy/changes')({
  component: PrivacyPolicyChangesPage,
})
