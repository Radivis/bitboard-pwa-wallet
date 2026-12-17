/**
 * Exit-tree discs sit on an elevation-1 card. A confirmed node matches that
 * card. Every other node uses elevation 3.
 */
export function exitTreeNodeFillClassName(confirmed: boolean): string {
  return confirmed ? 'bg-[var(--design-elevation-1)]' : 'bg-[var(--design-elevation-3)]'
}

/**
 * Unconfirmed nodes paint the relative elevation-2 stack. Confirmed nodes have
 * no shadow. The variable is set on `[data-slot="exit-tree-node"]`.
 */
export const exitTreeNodeShadowClassName = 'shadow-[var(--exit-tree-node-shadow)]'

/** Focus ring offset matches the elevation-1 card, so the gap is not a network hue. */
export const exitTreeNodeFocusRingClassName =
  'ring-2 ring-blue-300 ring-offset-2 ring-offset-[var(--design-surface-card)]'

export function exitTreeNodeSurfaceClassName(confirmed: boolean): string {
  const fillClassName = exitTreeNodeFillClassName(confirmed)
  if (confirmed) return fillClassName
  return `${fillClassName} ${exitTreeNodeShadowClassName}`
}
