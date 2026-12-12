import { createFileRoute, Outlet } from '@tanstack/react-router'

export const Route = createFileRoute('/guides/move-to-bitcoin-codex-com')({
  component: MoveToBitcoinCodexGuideLayout,
})

function MoveToBitcoinCodexGuideLayout() {
  return <Outlet />
}
