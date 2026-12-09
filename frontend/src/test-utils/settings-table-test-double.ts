/**
 * In-memory `settings` table for Vitest. Writes inside `transaction().execute`
 * roll back when the callback throws, matching Kysely.
 */
export const settingsTableRows = new Map<string, string>()

let settingsWriteFailureKey: string | null = null

export function resetSettingsTableTestDouble(): void {
  settingsTableRows.clear()
  settingsWriteFailureKey = null
}

/** The next write of `key` throws before changing the row. */
export function failNextSettingsWrite(key: string): void {
  settingsWriteFailureKey = key
}

function applySettingsWrite(key: string, value: string): void {
  if (settingsWriteFailureKey !== key) {
    settingsTableRows.set(key, value)
    return
  }
  settingsWriteFailureKey = null
  throw new Error('settings write failed')
}

function restoreSettingsTableRows(snapshot: Map<string, string>): void {
  settingsTableRows.clear()
  for (const [key, value] of snapshot) {
    settingsTableRows.set(key, value)
  }
}

function settingsSelect(column: string) {
  return {
    where: (_column: string, _op: string, key: string) => ({
      executeTakeFirst: async () => {
        const value = settingsTableRows.get(key)
        if (value == null) return undefined
        if (column === 'key') return { key }
        return { value }
      },
    }),
  }
}

export const settingsTableDatabaseDouble = {
  selectFrom: () => ({
    select: (column: string) => settingsSelect(column),
  }),
  updateTable: () => ({
    set: (patch: { value: string }) => ({
      where: (_column: string, _op: string, key: string) => ({
        execute: async () => {
          applySettingsWrite(key, patch.value)
        },
      }),
    }),
  }),
  insertInto: () => ({
    values: (row: { key: string; value: string }) => {
      const writeRow = async () => {
        applySettingsWrite(row.key, row.value)
      }
      return {
        execute: writeRow,
        onConflict: () => ({ execute: writeRow }),
      }
    },
  }),
  deleteFrom: () => ({
    where: (_column: string, _op: string, key: string) => ({
      execute: async () => {
        settingsTableRows.delete(key)
      },
    }),
  }),
  transaction: () => ({
    execute: async (
      callback: (transaction: typeof settingsTableDatabaseDouble) => Promise<unknown>,
    ) => {
      const snapshot = new Map(settingsTableRows)
      try {
        return await callback(settingsTableDatabaseDouble)
      } catch (error) {
        restoreSettingsTableRows(snapshot)
        throw error
      }
    },
  }),
}
