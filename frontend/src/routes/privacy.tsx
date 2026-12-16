import { createFileRoute, Outlet } from '@tanstack/react-router'

export const Route = createFileRoute('/privacy')({
  component: PrivacyLayout,
})

function PrivacyLayout() {
  return <Outlet />
}
