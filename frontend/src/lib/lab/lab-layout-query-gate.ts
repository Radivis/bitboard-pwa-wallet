export type LabLayoutQueryGate = 'loading' | 'error' | 'ready'

/**
 * Loading and error screens replace the lab outlet only before the first successful load.
 * A later refetch keeps the open page, including a confirmation dialog.
 */
export function labLayoutQueryGate(query: {
  data: unknown
  isPending: boolean
  isError: boolean
}): LabLayoutQueryGate {
  if (query.data != null) return 'ready'
  if (query.isError) return 'error'
  return 'loading'
}
