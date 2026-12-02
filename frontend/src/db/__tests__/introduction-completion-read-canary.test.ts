import { beforeEach, describe, expect, it, vi } from 'vitest'
import { reportIntroductionCompletionReadCanary } from '@/db/introduction-completion-read-canary'
import { WALLET_SQLITE_OPFS_BASENAME } from '@/db/opfs/opfs-sqlite-database-names'
import {
  initialSqliteStorageAvailability,
  SqliteStorageAvailabilityEventType,
} from '@/stores/sqliteStorageAvailability'
import { useSqliteStorageAvailabilityStore } from '@/stores/sqliteStorageAvailabilityStore'

const opfsRootFileExists = vi.hoisted(() => vi.fn<(fileName: string) => Promise<boolean>>())
const assessOpfsLikelyUnsupported = vi.hoisted(() => vi.fn<() => Promise<boolean>>())

vi.mock('@/db/opfs/opfs-root-file', () => ({
  opfsRootFileExists: (fileName: string) => opfsRootFileExists(fileName),
}))

vi.mock('@/db/opfs/opfs-capability', () => ({
  assessOpfsLikelyUnsupported: () => assessOpfsLikelyUnsupported(),
}))

const failedRead = {
  isPending: false,
  isError: true,
  error: new Error('sqlite failure'),
}

function resetStorage(): void {
  useSqliteStorageAvailabilityStore.setState({ availability: initialSqliteStorageAvailability })
  reportIntroductionCompletionReadCanary({
    isPending: false,
    isError: false,
    error: null,
  })
}

describe('introduction completion read canary', () => {
  beforeEach(() => {
    opfsRootFileExists.mockReset()
    assessOpfsLikelyUnsupported.mockReset()
    resetStorage()
  })

  it('reports an unreadable wallet database when the OPFS file exists', async () => {
    opfsRootFileExists.mockResolvedValue(true)

    reportIntroductionCompletionReadCanary(failedRead)

    await vi.waitFor(() => {
      expect(useSqliteStorageAvailabilityStore.getState().availability.phase).toBe('unreadable')
    })
    expect(opfsRootFileExists).toHaveBeenCalledWith(WALLET_SQLITE_OPFS_BASENAME)
    const unreadable = useSqliteStorageAvailabilityStore.getState().availability
    if (unreadable.phase !== 'unreadable') {
      throw new Error('Expected the wallet database to be unreadable')
    }
    expect(unreadable.lastErrorMessage).toBe('sqlite failure')
    expect(assessOpfsLikelyUnsupported).not.toHaveBeenCalled()
  })

  it('keeps the pre-existing SqliteStorage failure when the OPFS file is absent', async () => {
    opfsRootFileExists.mockResolvedValue(false)
    assessOpfsLikelyUnsupported.mockResolvedValue(true)
    useSqliteStorageAvailabilityStore.getState().applySqliteStorageAvailabilityEvent({
      type: SqliteStorageAvailabilityEventType.sqliteStorageOpenFailed,
      lastErrorMessage: 'opfs init failed',
      opfsLikelyUnsupported: true,
    })

    reportIntroductionCompletionReadCanary(failedRead)
    await vi.waitFor(() => {
      expect(opfsRootFileExists).toHaveBeenCalled()
    })
    await opfsRootFileExists.mock.results[0]?.value

    const storageState = useSqliteStorageAvailabilityStore.getState().availability
    expect(storageState).toMatchObject({
      phase: 'unavailable',
      opfsLikelyUnsupported: true,
      lastErrorMessage: 'opfs init failed',
      databaseAccessFailureClassified: true,
    })
    expect(assessOpfsLikelyUnsupported).not.toHaveBeenCalled()
  })

  it('uses the pre-existing SqliteStorage failure when the file is absent and storage still looked available', async () => {
    opfsRootFileExists.mockResolvedValue(false)
    assessOpfsLikelyUnsupported.mockResolvedValue(false)

    reportIntroductionCompletionReadCanary(failedRead)

    await vi.waitFor(() => {
      expect(useSqliteStorageAvailabilityStore.getState().availability.phase).toBe('unavailable')
    })
    expect(useSqliteStorageAvailabilityStore.getState().availability).toMatchObject({
      phase: 'unavailable',
      opfsLikelyUnsupported: false,
      lastErrorMessage: 'sqlite failure',
      databaseAccessFailureClassified: true,
    })
  })
})
