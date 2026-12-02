import { afterEach, describe, expect, it } from 'vitest'
import {
  initialSqliteStorageAvailability,
  isWalletDatabaseAccessFailureClassified,
  SqliteStorageAvailabilityEventType,
  transitionSqliteStorageAvailability,
  visibleSqliteStorageFailure,
} from '@/stores/sqliteStorageAvailability'
import { useSqliteStorageAvailabilityStore } from '@/stores/sqliteStorageAvailabilityStore'

const openFailure = {
  type: SqliteStorageAvailabilityEventType.sqliteStorageOpenFailed,
  lastErrorMessage: 'opfs init failed',
  opfsLikelyUnsupported: false,
}

describe('SqliteStorage availability', () => {
  afterEach(() => {
    useSqliteStorageAvailabilityStore.setState({ availability: initialSqliteStorageAvailability })
  })

  it('hides an open failure while the introduction read is in progress and clears it when the read succeeds', () => {
    const unavailable = transitionSqliteStorageAvailability(
      initialSqliteStorageAvailability,
      openFailure,
    )
    const reading = transitionSqliteStorageAvailability(unavailable, { type: SqliteStorageAvailabilityEventType.introductionReadStarted })

    expect(visibleSqliteStorageFailure(reading)).toBeNull()
    expect(isWalletDatabaseAccessFailureClassified(reading)).toBe(false)

    const succeeded = transitionSqliteStorageAvailability(reading, { type: SqliteStorageAvailabilityEventType.introductionReadSucceeded })
    expect(succeeded).toEqual({ phase: 'available' })
  })

  it('keeps the startup open failure when the wallet file is missing', () => {
    const unavailable = transitionSqliteStorageAvailability(
      initialSqliteStorageAvailability,
      { ...openFailure, opfsLikelyUnsupported: true },
    )
    const classifying = transitionSqliteStorageAvailability(unavailable, {
      type: SqliteStorageAvailabilityEventType.walletDatabaseAccessFailureReported,
      lastErrorMessage: 'sqlite failure',
    })
    const kept = transitionSqliteStorageAvailability(classifying, {
      type: SqliteStorageAvailabilityEventType.walletDatabaseFileMissing,
    })

    expect(kept).toEqual({
      phase: 'unavailable',
      lastErrorMessage: 'opfs init failed',
      opfsLikelyUnsupported: true,
      databaseAccessFailureClassified: true,
    })
    expect(visibleSqliteStorageFailure(classifying)).toBeNull()
  })

  it('ignores a classification that a newer introduction read has superseded', () => {
    const store = useSqliteStorageAvailabilityStore.getState()
    store.applySqliteStorageAvailabilityEvent({ type: SqliteStorageAvailabilityEventType.introductionReadSucceeded })
    const classifying = store.applySqliteStorageAvailabilityEvent({
      type: SqliteStorageAvailabilityEventType.walletDatabaseAccessFailureReported,
      lastErrorMessage: 'sqlite failure',
    })
    if (classifying.phase !== 'classifyingAccessFailure') {
      throw new Error('Expected a wallet-database access classification to start')
    }
    expect(classifying.classification).toEqual({})
    store.applySqliteStorageAvailabilityEvent({ type: SqliteStorageAvailabilityEventType.introductionReadStarted })

    const afterStaleResult = store.applyCurrentWalletDatabaseAccessClassification(
      classifying.classification,
      { type: SqliteStorageAvailabilityEventType.walletDatabaseMarkedUnreadable, lastErrorMessage: 'sqlite failure' },
    )

    expect(afterStaleResult.phase).toBe('readingIntroduction')
    expect(visibleSqliteStorageFailure(afterStaleResult)).toBeNull()
    expect(useSqliteStorageAvailabilityStore.getState().availability).toBe(afterStaleResult)
  })

  it('shows an already unreadable database again without another classification', () => {
    const unreadable = transitionSqliteStorageAvailability(initialSqliteStorageAvailability, {
      type: SqliteStorageAvailabilityEventType.walletDatabaseMarkedUnreadable,
      lastErrorMessage: 'sqlite failure',
    })
    const reading = transitionSqliteStorageAvailability(unreadable, { type: SqliteStorageAvailabilityEventType.introductionReadStarted })
    const reportedAgain = transitionSqliteStorageAvailability(reading, {
      type: SqliteStorageAvailabilityEventType.walletDatabaseAccessFailureReported,
      lastErrorMessage: 'sqlite failure',
    })

    expect(reportedAgain).toEqual({ phase: 'unreadable', lastErrorMessage: 'sqlite failure' })
    expect(isWalletDatabaseAccessFailureClassified(reportedAgain)).toBe(true)
  })

  it('records a new open failure as unclassified after a finished classification', () => {
    const unreadable = transitionSqliteStorageAvailability(initialSqliteStorageAvailability, {
      type: SqliteStorageAvailabilityEventType.walletDatabaseMarkedUnreadable,
      lastErrorMessage: 'sqlite failure',
    })
    const openedAfterUnreadable = transitionSqliteStorageAvailability(unreadable, {
      ...openFailure,
      lastErrorMessage: 'opfs init failed later',
    })

    expect(openedAfterUnreadable).toEqual({
      phase: 'unavailable',
      lastErrorMessage: 'opfs init failed later',
      opfsLikelyUnsupported: false,
      databaseAccessFailureClassified: false,
    })

    const classifiedUnavailable = transitionSqliteStorageAvailability(
      transitionSqliteStorageAvailability(initialSqliteStorageAvailability, {
        ...openFailure,
        opfsLikelyUnsupported: true,
      }),
      {
        type: SqliteStorageAvailabilityEventType.walletDatabaseAccessClassifiedAsUnavailable,
        lastErrorMessage: 'opfs init failed',
        opfsLikelyUnsupported: true,
      },
    )
    const openedAfterClassified = transitionSqliteStorageAvailability(classifiedUnavailable, {
      ...openFailure,
      lastErrorMessage: 'a later open failure',
    })

    expect(isWalletDatabaseAccessFailureClassified(classifiedUnavailable)).toBe(true)
    const repeatedOpenFailure = transitionSqliteStorageAvailability(classifiedUnavailable, {
      ...openFailure,
      opfsLikelyUnsupported: true,
    })
    expect(repeatedOpenFailure).toBe(classifiedUnavailable)
    expect(openedAfterClassified).toEqual({
      phase: 'unavailable',
      lastErrorMessage: 'a later open failure',
      opfsLikelyUnsupported: false,
      databaseAccessFailureClassified: false,
    })
  })

  it('leaves the startup open failure unclassified until a database access check finishes', () => {
    const unavailable = transitionSqliteStorageAvailability(
      initialSqliteStorageAvailability,
      openFailure,
    )

    expect(isWalletDatabaseAccessFailureClassified(unavailable)).toBe(false)
    expect(visibleSqliteStorageFailure(unavailable)).toEqual({
      kind: 'openFailed',
      lastErrorMessage: 'opfs init failed',
    })
  })
})
