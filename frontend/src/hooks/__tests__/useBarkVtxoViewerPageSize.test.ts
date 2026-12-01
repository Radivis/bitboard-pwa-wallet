import { describe, expect, it } from 'vitest'
import {
  BARK_VTXO_VIEWER_PAGE_SIZE_BY_VIEWPORT,
  resolveBarkVtxoViewerPageSize,
} from '@/hooks/useBarkVtxoViewerPageSize'

describe('resolveBarkVtxoViewerPageSize', () => {
  it('returns 6 cards below the two-column grid', () => {
    expect(resolveBarkVtxoViewerPageSize(639)).toBe(BARK_VTXO_VIEWER_PAGE_SIZE_BY_VIEWPORT.small)
  })

  it('returns 12 cards from the two-column grid up to the three-column grid', () => {
    expect(resolveBarkVtxoViewerPageSize(640)).toBe(BARK_VTXO_VIEWER_PAGE_SIZE_BY_VIEWPORT.medium)
    expect(resolveBarkVtxoViewerPageSize(1023)).toBe(BARK_VTXO_VIEWER_PAGE_SIZE_BY_VIEWPORT.medium)
  })

  it('returns 18 cards at the three-column grid and above', () => {
    expect(resolveBarkVtxoViewerPageSize(1024)).toBe(BARK_VTXO_VIEWER_PAGE_SIZE_BY_VIEWPORT.large)
  })
})
