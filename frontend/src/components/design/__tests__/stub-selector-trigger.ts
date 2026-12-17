import { vi } from 'vitest'

export function stubSelectorTrigger(controlsId: string, buttonLeft: number, viewportWidth: number) {
  vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(viewportWidth)
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const left = this.getAttribute('aria-controls') === controlsId ? buttonLeft : 0
    return {
      x: left,
      y: 0,
      left,
      top: 0,
      right: left + 48,
      bottom: 48,
      width: 48,
      height: 48,
      toJSON() {
        return {}
      },
    }
  })
}
