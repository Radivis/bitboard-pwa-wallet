import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  INFOMODE_TOGGLE_TOAST_SESSION_KEY,
  consumeInfomodeToggleToastSlot,
} from '@/lib/infomode/infomode-toggle-toast'

describe('consumeInfomodeToggleToastSlot', () => {
  beforeEach(() => {
    sessionStorage.removeItem(INFOMODE_TOGGLE_TOAST_SESSION_KEY)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    sessionStorage.removeItem(INFOMODE_TOGGLE_TOAST_SESSION_KEY)
  })

  it('reserves the first two toasts and refuses the third', () => {
    expect(consumeInfomodeToggleToastSlot()).toBe(true)
    expect(sessionStorage.getItem(INFOMODE_TOGGLE_TOAST_SESSION_KEY)).toBe('1')

    expect(consumeInfomodeToggleToastSlot()).toBe(true)
    expect(sessionStorage.getItem(INFOMODE_TOGGLE_TOAST_SESSION_KEY)).toBe('2')

    expect(consumeInfomodeToggleToastSlot()).toBe(false)
    expect(sessionStorage.getItem(INFOMODE_TOGGLE_TOAST_SESSION_KEY)).toBe('2')
  })

  it('treats a non-numeric stored count as zero', () => {
    sessionStorage.setItem(INFOMODE_TOGGLE_TOAST_SESSION_KEY, 'not-a-count')

    expect(consumeInfomodeToggleToastSlot()).toBe(true)
    expect(sessionStorage.getItem(INFOMODE_TOGGLE_TOAST_SESSION_KEY)).toBe('1')
  })

  it('does not reserve a toast when session storage cannot be read', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('session storage blocked')
    })

    expect(consumeInfomodeToggleToastSlot()).toBe(false)
  })

  it('does not reserve a toast when the count cannot be stored', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('session storage full')
    })

    expect(consumeInfomodeToggleToastSlot()).toBe(false)
    expect(sessionStorage.getItem(INFOMODE_TOGGLE_TOAST_SESSION_KEY)).toBeNull()
  })
})
