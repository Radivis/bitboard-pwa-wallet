import { create } from 'zustand'
import {
  initialSqliteStorageAvailability,
  transitionSqliteStorageAvailability,
  type SqliteStorageAvailability,
  type SqliteStorageAvailabilityEvent,
} from '@/stores/sqliteStorageAvailability'

interface SqliteStorageAvailabilityState {
  availability: SqliteStorageAvailability
  applySqliteStorageAvailabilityEvent: (
    event: SqliteStorageAvailabilityEvent,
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
}))
