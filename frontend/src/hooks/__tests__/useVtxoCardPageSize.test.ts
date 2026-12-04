import { describe, expect, it } from 'vitest'
import {
  VTXO_CARD_PAGE_SIZE_BY_VIEWPORT,
  resolveVtxoCardPageSize,
} from '@/hooks/useVtxoCardPageSize'

describe('resolveVtxoCardPageSize', () => {
  it('returns 6 cards below the two-column grid', () => {
    expect(resolveVtxoCardPageSize(639)).toBe(VTXO_CARD_PAGE_SIZE_BY_VIEWPORT.small)
  })

  it('returns 12 cards from the two-column grid up to the three-column grid', () => {
    expect(resolveVtxoCardPageSize(640)).toBe(VTXO_CARD_PAGE_SIZE_BY_VIEWPORT.medium)
    expect(resolveVtxoCardPageSize(1023)).toBe(VTXO_CARD_PAGE_SIZE_BY_VIEWPORT.medium)
  })

  it('returns 18 cards at the three-column grid and above', () => {
    expect(resolveVtxoCardPageSize(1024)).toBe(VTXO_CARD_PAGE_SIZE_BY_VIEWPORT.large)
  })
})
