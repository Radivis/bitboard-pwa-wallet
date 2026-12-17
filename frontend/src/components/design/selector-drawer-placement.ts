import { useLayoutEffect, useState, type RefObject } from 'react'

/** Matches `w-[248px]` on the shared drawer panel. Used when the panel has not been laid out yet. */
export const SELECTOR_DRAWER_WIDTH_PX = 248

const ANCHORED_CORNER_CLASS = 'rounded-bl-[32px] rounded-br-[32px]'
const LEFT_EDGE_CORNER_CLASS = 'rounded-br-[32px]'

/**
 * Left edge of a selector menu.
 * Aligns with the trigger when the panel fits in the viewport; otherwise pins to the left
 * edge so the menu does not sit where the right-docked navigation menu sits.
 * A trigger at x <= 0, or a missing trigger reported as 0, is the left edge.
 */
export function selectorDrawerLeftPx(
  buttonLeft: number,
  viewportWidth: number,
  panelWidth: number,
): number {
  if (!(buttonLeft > 0)) return 0
  if (buttonLeft + panelWidth <= viewportWidth) return buttonLeft
  return 0
}

/** Bottom corners: both when the panel floats under the trigger, only the inner one when flush left. */
export function selectorDrawerCornerClassName(leftPx: number): string {
  return leftPx === 0 ? LEFT_EDGE_CORNER_CLASS : ANCHORED_CORNER_CLASS
}

/**
 * Tracks the trigger's x while the panel is entering or open.
 * While the panel is exiting, the last left is kept so the upward animation does not jump.
 */
export function useSelectorDrawerLeft(
  panelRef: RefObject<HTMLElement | null>,
  triggerControlsId: string,
  placed: boolean,
): number {
  const [leftPx, setLeftPx] = useState(0)

  useLayoutEffect(() => {
    if (!placed) return

    function place() {
      const trigger = document.querySelector(`[aria-controls="${triggerControlsId}"]`)
      const buttonLeft = trigger?.getBoundingClientRect().left ?? 0
      const measuredWidth = panelRef.current?.offsetWidth ?? 0
      const panelWidth = measuredWidth > 0 ? measuredWidth : SELECTOR_DRAWER_WIDTH_PX
      setLeftPx(
        selectorDrawerLeftPx(buttonLeft, document.documentElement.clientWidth, panelWidth),
      )
    }

    place()
    window.addEventListener('resize', place)
    const trigger = document.querySelector(`[aria-controls="${triggerControlsId}"]`)
    const stopObserving = trigger == null ? () => {} : observeTriggerReflow(trigger, place)
    return () => {
      window.removeEventListener('resize', place)
      stopObserving()
    }
  }, [placed, panelRef, triggerControlsId])

  return leftPx
}

/**
 * A sibling such as the back button or wallet name can move the trigger without
 * resizing the trigger itself, so the header chain is observed as well.
 */
function observeTriggerReflow(trigger: Element, onReflow: () => void): () => void {
  if (typeof ResizeObserver === 'undefined') return () => {}
  const observer = new ResizeObserver(onReflow)
  const header = trigger.closest('header')
  let node: Element | null = trigger
  while (node != null) {
    observer.observe(node)
    if (node === header) break
    node = node.parentElement
  }
  return () => observer.disconnect()
}
