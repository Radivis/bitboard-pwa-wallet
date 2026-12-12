import { createFileRoute, Outlet } from '@tanstack/react-router'

export const Route = createFileRoute('/wallet/setup')({
  component: SetupLayout,
})

function SetupLayout() {
  return (
    <div className="mx-auto w-full max-w-md">
      <Outlet />
    </div>
  )
}
