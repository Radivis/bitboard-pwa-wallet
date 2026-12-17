import { useSyncExternalStore } from 'react'

/**
 * Cards per page by viewport tier. The grid is one column below `sm`, two columns
 * from `sm`, and three from `lg`, so each tier is six full rows.
 */
export const VTXO_CARD_PAGE_SIZE_BY_VIEWPORT = {
  small: 6,
  medium: 12,
  large: 18,
} as const

/** Tailwind default `sm` breakpoint (40rem). Two card columns from this width. */
export const VTXO_CARD_SM_MIN_WIDTH_PX = 640

/** Tailwind default `lg` breakpoint (64rem). Three card columns from this width. */
export const VTXO_CARD_LG_MIN_WIDTH_PX = 1024

export function resolveVtxoCardPageSize(viewportWidthPx: number): number {
  if (viewportWidthPx >= VTXO_CARD_LG_MIN_WIDTH_PX) {
    return VTXO_CARD_PAGE_SIZE_BY_VIEWPORT.large
  }
  if (viewportWidthPx >= VTXO_CARD_SM_MIN_WIDTH_PX) {
    return VTXO_CARD_PAGE_SIZE_BY_VIEWPORT.medium
  }
  return VTXO_CARD_PAGE_SIZE_BY_VIEWPORT.small
}

function readVtxoCardPageSize(): number {
  if (typeof window === 'undefined') {
    return VTXO_CARD_PAGE_SIZE_BY_VIEWPORT.large
  }
  return resolveVtxoCardPageSize(window.innerWidth)
}

function subscribeViewportWidth(onStoreChange: () => void): () => void {
  window.addEventListener('resize', onStoreChange)
  return () => window.removeEventListener('resize', onStoreChange)
}

/** Responsive page size for the Arkade and Bark VTXO card grids. */
export function useVtxoCardPageSize(): number {
  return useSyncExternalStore(
    subscribeViewportWidth,
    readVtxoCardPageSize,
    () => VTXO_CARD_PAGE_SIZE_BY_VIEWPORT.large,
  )
}
