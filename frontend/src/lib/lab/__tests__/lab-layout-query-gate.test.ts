import { describe, expect, it } from 'vitest'
import { labLayoutQueryGate } from '@/lib/lab/lab-layout-query-gate'

const loadedChain = { blocks: [] }

describe('labLayoutQueryGate', () => {
  it('keeps the lab page when a refetch fails after data has loaded', () => {
    expect(
      labLayoutQueryGate({ data: loadedChain, isPending: false, isError: true }),
    ).toBe('ready')
  })

  it('keeps the lab page while a refetch is in flight', () => {
    expect(
      labLayoutQueryGate({ data: loadedChain, isPending: true, isError: false }),
    ).toBe('ready')
  })

  it('shows loading before the first result', () => {
    expect(labLayoutQueryGate({ data: undefined, isPending: true, isError: false })).toBe(
      'loading',
    )
  })

  it('shows the error when the first load fails', () => {
    expect(labLayoutQueryGate({ data: undefined, isPending: false, isError: true })).toBe(
      'error',
    )
  })
})
