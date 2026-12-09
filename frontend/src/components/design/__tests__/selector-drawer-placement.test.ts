import { describe, expect, it } from 'vitest'
import { selectorDrawerLeftPx } from '@/components/design/selector-drawer-placement'

const PANEL_WIDTH_PX = 248

describe('selectorDrawerLeftPx', () => {
  it('starts at the trigger when the panel fits, including an exact fit', () => {
    expect(selectorDrawerLeftPx(120, 800, PANEL_WIDTH_PX)).toBe(120)
    expect(selectorDrawerLeftPx(72, 320, PANEL_WIDTH_PX)).toBe(72)
  })

  it('pins to the left edge when the panel would pass the right edge', () => {
    expect(selectorDrawerLeftPx(73, 320, PANEL_WIDTH_PX)).toBe(0)
    expect(selectorDrawerLeftPx(200, 400, PANEL_WIDTH_PX)).toBe(0)
  })

  it('pins to the left edge when the trigger is already at or past the left edge', () => {
    expect(selectorDrawerLeftPx(0, 800, PANEL_WIDTH_PX)).toBe(0)
    expect(selectorDrawerLeftPx(-8, 800, PANEL_WIDTH_PX)).toBe(0)
  })
})
