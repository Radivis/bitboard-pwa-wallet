/**
 * One-shot move from a pre-rename browser storage key to its current name.
 * A value already stored under `currentKey` wins. Otherwise a legacy value is
 * copied across and the old key is removed, so deleting the new key later
 * does not restore the old one.
 */
export function readBrowserStorageMigratingLegacyKey(
  storage: Storage,
  currentKey: string,
  legacyKey: string,
): string | null {
  let currentValue: string | null
  try {
    currentValue = storage.getItem(currentKey)
  } catch {
    return null
  }
  if (currentValue != null) return currentValue

  let legacyValue: string | null
  try {
    legacyValue = storage.getItem(legacyKey)
  } catch {
    return null
  }
  if (legacyValue == null) return null

  try {
    storage.setItem(currentKey, legacyValue)
    storage.removeItem(legacyKey)
  } catch {
    return legacyValue
  }
  return legacyValue
}

/** Drops both names. Used when a session dismiss must not be restored from the legacy key. */
export function removeBrowserStorageKeyAndLegacy(
  storage: Storage,
  currentKey: string,
  legacyKey: string,
): void {
  try {
    storage.removeItem(currentKey)
    storage.removeItem(legacyKey)
  } catch {
    // Private mode or a disabled storage API. The in-memory UI state still updates.
  }
}
