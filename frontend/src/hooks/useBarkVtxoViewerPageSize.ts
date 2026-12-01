import { useSyncExternalStore } from 'react'

/**
 * Cards per page by viewport tier. The grid is one column below `sm`, two columns
 * from `sm`, and three from `lg`, so each tier is six full rows.
 */
export const BARK_VTXO_VIEWER_PAGE_SIZE_BY_VIEWPORT = {
  small: 6,
  medium: 12,
  large: 18,
} as const

/** Tailwind default `sm` breakpoint (40rem). Two card columns from this width. */
export const BARK_VTXO_VIEWER_SM_MIN_WIDTH_PX = 640

/** Tailwind default `lg` breakpoint (64rem). Three card columns from this width. */
export const BARK_VTXO_VIEWER_LG_MIN_WIDTH_PX = 1024

export function resolveBarkVtxoViewerPageSize(viewportWidthPx: number): number {
  if (viewportWidthPx >= BARK_VTXO_VIEWER_LG_MIN_WIDTH_PX) {
    return BARK_VTXO_VIEWER_PAGE_SIZE_BY_VIEWPORT.large
  }
  if (viewportWidthPx >= BARK_VTXO_VIEWER_SM_MIN_WIDTH_PX) {
    return BARK_VTXO_VIEWER_PAGE_SIZE_BY_VIEWPORT.medium
  }
  return BARK_VTXO_VIEWER_PAGE_SIZE_BY_VIEWPORT.small
}

function readBarkVtxoViewerPageSize(): number {
  if (typeof window === 'undefined') {
    return BARK_VTXO_VIEWER_PAGE_SIZE_BY_VIEWPORT.large
  }
  return resolveBarkVtxoViewerPageSize(window.innerWidth)
}

function subscribeViewportWidth(onStoreChange: () => void): () => void {
  window.addEventListener('resize', onStoreChange)
  return () => window.removeEventListener('resize', onStoreChange)
}

/** Responsive page size for the Bark VTXO card grid. */
export function useBarkVtxoViewerPageSize(): number {
  return useSyncExternalStore(
    subscribeViewportWidth,
    readBarkVtxoViewerPageSize,
    () => BARK_VTXO_VIEWER_PAGE_SIZE_BY_VIEWPORT.large,
  )
}
