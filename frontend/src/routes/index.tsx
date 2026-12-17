import { createFileRoute } from '@tanstack/react-router'
import { StartRoute } from '@/pages/start/StartRoute'

export const Route = createFileRoute('/')({
  component: StartRoute,
})
