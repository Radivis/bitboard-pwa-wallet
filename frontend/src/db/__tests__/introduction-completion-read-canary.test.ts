import { beforeEach, describe, expect, it, vi } from 'vitest'
import { reportIntroductionCompletionReadCanary } from '@/db/introduction-completion-read-canary'
import { WALLET_SQLITE_OPFS_BASENAME } from '@/db/opfs/opfs-sqlite-database-names'
import {
  cancelWalletDatabaseAccessCheck,
  reportWalletDatabaseAccessFailure,
} from '@/db/wallet-database-access-failure'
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

const pendingRead = {
  isPending: true,
  isFetchedAfterMount: false,
  isError: false,
  error: null,
}

const freshSuccessfulRead = {
  isPending: false,
  isFetchedAfterMount: true,
  isError: false,
  error: null,
}

const cachedSuccessfulRead = {
  isPending: false,
  isFetchedAfterMount: false,
  isError: false,
  error: null,
}

const failedRead = {
  isPending: false,
  isFetchedAfterMount: true,
  isError: true,
  error: new Error('sqlite failure'),
}

function resetStorage(): void {
  cancelWalletDatabaseAccessCheck()
  useSqliteStorageAvailabilityStore.setState({ availability: initialSqliteStorageAvailability })
}

describe('introduction completion read canary', () => {
  beforeEach(() => {
    opfsRootFileExists.mockReset()
    assessOpfsLikelyUnsupported.mockReset()
    resetStorage()
  })

  it('leaves a save failure in place when the completion row is only cached', () => {
    useSqliteStorageAvailabilityStore.getState().applySqliteStorageAvailabilityEvent({
      type: SqliteStorageAvailabilityEventType.accessFailureClassifiedAsUnreadable,
      lastErrorMessage: 'sqlite failure',
    })

    reportIntroductionCompletionReadCanary(cachedSuccessfulRead)

    expect(useSqliteStorageAvailabilityStore.getState().availability).toEqual({
      phase: 'unreadable',
      lastErrorMessage: 'sqlite failure',
    })
  })

  it('clears a save failure after a completion read finishes on this visit', () => {
    useSqliteStorageAvailabilityStore.getState().applySqliteStorageAvailabilityEvent({
      type: SqliteStorageAvailabilityEventType.accessFailureClassifiedAsUnreadable,
      lastErrorMessage: 'sqlite failure',
    })

    reportIntroductionCompletionReadCanary(freshSuccessfulRead)

    expect(useSqliteStorageAvailabilityStore.getState().availability).toEqual({ phase: 'available' })
  })

  it('classifies the wallet database as unreadable when the OPFS file check throws', async () => {
    const probeError = new Error('opfs getFileHandle failed')
    opfsRootFileExists.mockRejectedValue(probeError)
    useSqliteStorageAvailabilityStore.getState().applySqliteStorageAvailabilityEvent({
      type: SqliteStorageAvailabilityEventType.sqliteStorageOpenFailed,
      lastErrorMessage: 'opfs init failed',
      opfsLikelyUnsupported: true,
    })
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})

    try {
      reportIntroductionCompletionReadCanary(failedRead)

      await vi.waitFor(() => {
        expect(useSqliteStorageAvailabilityStore.getState().availability.phase).toBe('unreadable')
      })
      expect(useSqliteStorageAvailabilityStore.getState().availability).toEqual({
        phase: 'unreadable',
        lastErrorMessage: 'sqlite failure',
      })
      expect(consoleError).toHaveBeenCalledWith(
        'Failed to check for the wallet database file in OPFS',
        probeError,
      )
      expect(assessOpfsLikelyUnsupported).not.toHaveBeenCalled()
    } finally {
      consoleError.mockRestore()
    }
  })

  it('drops a wallet-file check that an introduction read superseded', async () => {
    let resolveWalletDatabaseFileExists: (walletDatabaseFileExists: boolean) => void = () => {}
    opfsRootFileExists.mockReturnValue(
      new Promise((resolve) => {
        resolveWalletDatabaseFileExists = resolve
      }),
    )

    const supersededClassification = reportWalletDatabaseAccessFailure(failedRead.error)
    expect(opfsRootFileExists).toHaveBeenCalled()
    reportIntroductionCompletionReadCanary(pendingRead)

    resolveWalletDatabaseFileExists(true)
    await supersededClassification

    expect(useSqliteStorageAvailabilityStore.getState().availability.phase).toBe('readingIntroduction')
    expect(assessOpfsLikelyUnsupported).not.toHaveBeenCalled()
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
    useSqliteStorageAvailabilityStore.getState().applySqliteStorageAvailabilityEvent({
      type: SqliteStorageAvailabilityEventType.sqliteStorageOpenFailed,
      lastErrorMessage: 'opfs init failed',
      opfsLikelyUnsupported: true,
    })

    reportIntroductionCompletionReadCanary(failedRead)

    await vi.waitFor(() => {
      expect(useSqliteStorageAvailabilityStore.getState().availability).toMatchObject({
        phase: 'unavailable',
        opfsLikelyUnsupported: true,
        lastErrorMessage: 'opfs init failed',
        databaseAccessFailureClassified: true,
      })
    })
    expect(assessOpfsLikelyUnsupported).not.toHaveBeenCalled()
  })

  it('classifies an absent wallet file with the OPFS support check when storage looked available', async () => {
    opfsRootFileExists.mockResolvedValue(false)
    assessOpfsLikelyUnsupported.mockResolvedValue(false)

    reportIntroductionCompletionReadCanary(failedRead)

    await vi.waitFor(() => {
      expect(useSqliteStorageAvailabilityStore.getState().availability).toMatchObject({
        phase: 'unavailable',
        opfsLikelyUnsupported: false,
        lastErrorMessage: 'sqlite failure',
        databaseAccessFailureClassified: true,
      })
    })
    expect(assessOpfsLikelyUnsupported).toHaveBeenCalled()
  })
})
