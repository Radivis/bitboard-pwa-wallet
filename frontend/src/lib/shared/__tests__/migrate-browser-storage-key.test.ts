import { describe, expect, it } from 'vitest'
import {
  readBrowserStorageMigratingLegacyKey,
  removeBrowserStorageKeyAndLegacy,
} from '@/lib/shared/migrate-browser-storage-key'

function memoryStorage(initial: Record<string, string> = {}): Storage {
  const values = new Map(Object.entries(initial))
  return {
    get length() {
      return values.size
    },
    clear() {
      values.clear()
    },
    getItem(key: string) {
      return values.get(key) ?? null
    },
    key(index: number) {
      return [...values.keys()][index] ?? null
    },
    removeItem(key: string) {
      values.delete(key)
    },
    setItem(key: string, value: string) {
      values.set(key, value)
    },
  }
}

const currentKey = 'bitcoin-codex.example'
const legacyKey = 'bitboard.example'

describe('readBrowserStorageMigratingLegacyKey', () => {
  it('keeps an existing current value and leaves the legacy key alone', () => {
    const storage = memoryStorage({
      [currentKey]: 'en',
      [legacyKey]: 'de',
    })

    expect(readBrowserStorageMigratingLegacyKey(storage, currentKey, legacyKey)).toBe('en')
    expect(storage.getItem(legacyKey)).toBe('de')
  })

  it('copies a legacy value once and removes the old key', () => {
    const storage = memoryStorage({ [legacyKey]: '1' })

    expect(readBrowserStorageMigratingLegacyKey(storage, currentKey, legacyKey)).toBe('1')
    expect(storage.getItem(currentKey)).toBe('1')
    expect(storage.getItem(legacyKey)).toBeNull()
  })

  it('returns null when neither key is set', () => {
    const storage = memoryStorage()
    expect(readBrowserStorageMigratingLegacyKey(storage, currentKey, legacyKey)).toBeNull()
  })
})

describe('removeBrowserStorageKeyAndLegacy', () => {
  it('removes the current key and the legacy key', () => {
    const storage = memoryStorage({
      [currentKey]: '1',
      [legacyKey]: '1',
    })

    removeBrowserStorageKeyAndLegacy(storage, currentKey, legacyKey)

    expect(storage.getItem(currentKey)).toBeNull()
    expect(storage.getItem(legacyKey)).toBeNull()
  })
})
