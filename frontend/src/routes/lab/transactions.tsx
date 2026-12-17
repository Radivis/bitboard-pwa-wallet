import { createFileRoute } from '@tanstack/react-router'
import { TransactionsPage } from '@/pages/lab/TransactionsPage'

export const Route = createFileRoute('/lab/transactions')({
  component: TransactionsPage,
})
