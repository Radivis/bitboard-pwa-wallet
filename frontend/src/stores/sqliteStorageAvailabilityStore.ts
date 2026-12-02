import { create } from 'zustand'
import {
  initialSqliteStorageAvailability,
  isCurrentWalletDatabaseAccessClassification,
  transitionSqliteStorageAvailability,
  type SqliteStorageAvailability,
  type SqliteStorageAvailabilityEvent,
  type WalletDatabaseAccessClassification,
  type WalletDatabaseAccessClassificationEvent,
} from '@/stores/sqliteStorageAvailability'

interface SqliteStorageAvailabilityState {
  availability: SqliteStorageAvailability
  applySqliteStorageAvailabilityEvent: (
    event: SqliteStorageAvailabilityEvent,
  ) => SqliteStorageAvailability
  /**
   * Applies a file-check result only while `classification` is still the check
   * in the store. A newer read replaces that object, so this update leaves the
   * newer state unchanged.
   */
  applyCurrentWalletDatabaseAccessClassification: (
    classification: WalletDatabaseAccessClassification,
    event: WalletDatabaseAccessClassificationEvent,
  ) => SqliteStorageAvailability
}

export const useSqliteStorageAvailabilityStore = create<SqliteStorageAvailabilityState>((set, get) => ({
  availability: initialSqliteStorageAvailability,
  applySqliteStorageAvailabilityEvent: (event) => {
    const current = get().availability
    const availability = transitionSqliteStorageAvailability(current, event)
    if (availability === current) return current
    set({ availability })
    return availability
  },
  applyCurrentWalletDatabaseAccessClassification: (classification, event) => {
    let availability = get().availability
    set((state) => {
      if (!isCurrentWalletDatabaseAccessClassification(state.availability, classification)) {
        return state
      }
      availability = transitionSqliteStorageAvailability(state.availability, event)
      if (availability === state.availability) return state
      return { availability }
    })
    return availability
  },
}))
