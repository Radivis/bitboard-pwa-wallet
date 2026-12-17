/** How many Infomode on/off explanation toasts one browser tab may show. */
export const INFOMODE_TOGGLE_TOAST_MAX_PER_SESSION = 2

/** Counts Infomode toggle explanation toasts for the current tab. Survives reload. */
export const INFOMODE_TOGGLE_TOAST_SESSION_KEY = 'bitcoin-codex_infomode_toggle_toast_count'

function browserSessionStorage(): Storage | null {
  try {
    if (typeof sessionStorage === 'undefined' || sessionStorage == null) return null
    return sessionStorage
  } catch {
    return null
  }
}

/** Missing or non-numeric values count as zero so a bad write cannot block or repeat forever. */
function readStoredToggleToastCount(storage: Storage): number {
  const raw = storage.getItem(INFOMODE_TOGGLE_TOAST_SESSION_KEY)
  if (raw == null) return 0
  const parsed = Number.parseInt(raw, 10)
  if (!Number.isFinite(parsed) || parsed < 0) return 0
  if (String(parsed) !== raw.trim()) return 0
  return parsed
}

/**
 * Reserves one Infomode toggle explanation toast for this tab.
 * Returns false once two toasts have been reserved, or when session storage cannot be written.
 */
export function consumeInfomodeToggleToastSlot(): boolean {
  const storage = browserSessionStorage()
  if (storage == null) return false

  let shownCount: number
  try {
    shownCount = readStoredToggleToastCount(storage)
  } catch {
    return false
  }
  if (shownCount >= INFOMODE_TOGGLE_TOAST_MAX_PER_SESSION) return false

  try {
    storage.setItem(INFOMODE_TOGGLE_TOAST_SESSION_KEY, String(shownCount + 1))
  } catch {
    return false
  }
  return true
}
