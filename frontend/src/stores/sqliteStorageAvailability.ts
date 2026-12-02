/**
 * SqliteStorage status for the wallet database.
 *
 * `readingIntroduction` and `classifyingAccessFailure` hide any failure already
 * found. A successful introduction read clears it. A failed read stays hidden
 * until the OPFS file check classifies it.
 * `databaseAccessFailureClassified` is false for an open failure, so
 * `/` can keep its spinner until a later classification finishes.
 */

export type SqliteStorageAvailability =
  | { phase: 'available' }
  | {
      phase: 'readingIntroduction'
      rememberedFailure: RememberedSqliteStorageFailure | null
    }
  | {
      phase: 'classifyingAccessFailure'
      classification: WalletDatabaseAccessClassification
      rememberedFailure: RememberedSqliteStorageFailure | null
    }
  | {
      phase: 'unavailable'
      lastErrorMessage: string | null
      opfsLikelyUnsupported: boolean
      databaseAccessFailureClassified: boolean
    }
  | {
      phase: 'unreadable'
      lastErrorMessage: string | null
    }

export const SqliteStorageAvailabilityEventType = {
  introductionReadStarted: 'introductionReadStarted',
  introductionReadSucceeded: 'introductionReadSucceeded',
  walletDatabaseAccessFailureReported: 'walletDatabaseAccessFailureReported',
  sqliteStorageOpenFailed: 'sqliteStorageOpenFailed',
  walletDatabaseMarkedUnreadable: 'walletDatabaseMarkedUnreadable',
  walletDatabaseAccessClassifiedAsUnavailable: 'walletDatabaseAccessClassifiedAsUnavailable',
  walletDatabaseFileMissing: 'walletDatabaseFileMissing',
} as const

export type SqliteStorageAvailabilityEvent =
  | { type: typeof SqliteStorageAvailabilityEventType.introductionReadStarted }
  | { type: typeof SqliteStorageAvailabilityEventType.introductionReadSucceeded }
  | {
      type: typeof SqliteStorageAvailabilityEventType.walletDatabaseAccessFailureReported
      lastErrorMessage: string | null
    }
  | {
      type: typeof SqliteStorageAvailabilityEventType.sqliteStorageOpenFailed
      lastErrorMessage: string | null
      opfsLikelyUnsupported: boolean
    }
  | {
      type: typeof SqliteStorageAvailabilityEventType.walletDatabaseMarkedUnreadable
      lastErrorMessage: string | null
    }
  | {
      type: typeof SqliteStorageAvailabilityEventType.walletDatabaseAccessClassifiedAsUnavailable
      lastErrorMessage: string | null
      opfsLikelyUnsupported: boolean
    }
  | { type: typeof SqliteStorageAvailabilityEventType.walletDatabaseFileMissing }

/**
 * Identity of one in-flight wallet-database file check.
 * The object has no fields. Callers compare it with ===.
 * A newer check or introduction read replaces it.
 */
export type WalletDatabaseAccessClassification = Record<string, never>

export type WalletDatabaseAccessClassificationEvent = Extract<
  SqliteStorageAvailabilityEvent,
  {
    type:
      | typeof SqliteStorageAvailabilityEventType.walletDatabaseMarkedUnreadable
      | typeof SqliteStorageAvailabilityEventType.walletDatabaseAccessClassifiedAsUnavailable
      | typeof SqliteStorageAvailabilityEventType.walletDatabaseFileMissing
  }
>

export type VisibleSqliteStorageFailure =
  | {
      kind: 'unreadable'
      lastErrorMessage: string | null
    }
  | {
      kind: 'opfsUnsupported'
      lastErrorMessage: string | null
    }
  | {
      kind: 'openFailed'
      lastErrorMessage: string | null
    }

type RememberedSqliteStorageFailure =
  | {
      kind: 'unavailable'
      lastErrorMessage: string | null
      opfsLikelyUnsupported: boolean
    }
  | {
      kind: 'unreadable'
      lastErrorMessage: string | null
    }

export const initialSqliteStorageAvailability: SqliteStorageAvailability = { phase: 'available' }

export function transitionSqliteStorageAvailability(
  current: SqliteStorageAvailability,
  event: SqliteStorageAvailabilityEvent,
): SqliteStorageAvailability {
  switch (event.type) {
    case SqliteStorageAvailabilityEventType.introductionReadStarted:
      return startIntroductionRead(current)
    case SqliteStorageAvailabilityEventType.introductionReadSucceeded:
      return current.phase === 'available' ? current : initialSqliteStorageAvailability
    case SqliteStorageAvailabilityEventType.walletDatabaseAccessFailureReported:
      return beginWalletDatabaseAccessClassification(current, event)
    case SqliteStorageAvailabilityEventType.sqliteStorageOpenFailed:
      return recordSqliteStorageOpenFailure(current, event)
    case SqliteStorageAvailabilityEventType.walletDatabaseMarkedUnreadable:
      return markWalletDatabaseUnreadable(current, event.lastErrorMessage)
    case SqliteStorageAvailabilityEventType.walletDatabaseAccessClassifiedAsUnavailable:
      return classifyWalletDatabaseAsUnavailable(event)
    case SqliteStorageAvailabilityEventType.walletDatabaseFileMissing:
      return keepUnavailableWalletDatabase(current)
    default: {
      const unexpectedEvent: never = event
      throw new Error(`Unexpected SqliteStorage availability event: ${JSON.stringify(unexpectedEvent)}`)
    }
  }
}

export function visibleSqliteStorageFailure(
  availability: SqliteStorageAvailability,
): VisibleSqliteStorageFailure | null {
  switch (availability.phase) {
    case 'available':
    case 'readingIntroduction':
    case 'classifyingAccessFailure':
      return null
    case 'unreadable':
      return { kind: 'unreadable', lastErrorMessage: availability.lastErrorMessage }
    case 'unavailable':
      return {
        kind: availability.opfsLikelyUnsupported ? 'opfsUnsupported' : 'openFailed',
        lastErrorMessage: availability.lastErrorMessage,
      }
  }
}

export function isCurrentWalletDatabaseAccessClassification(
  availability: SqliteStorageAvailability,
  classification: WalletDatabaseAccessClassification,
): boolean {
  return (
    availability.phase === 'classifyingAccessFailure' &&
    availability.classification === classification
  )
}

export function isWalletDatabaseAccessFailureClassified(
  availability: SqliteStorageAvailability,
): boolean {
  return (
    availability.phase === 'unreadable' ||
    (availability.phase === 'unavailable' && availability.databaseAccessFailureClassified)
  )
}

function startIntroductionRead(current: SqliteStorageAvailability): SqliteStorageAvailability {
  if (current.phase === 'readingIntroduction') return current
  return { phase: 'readingIntroduction', rememberedFailure: rememberedFailureOf(current) }
}

function beginWalletDatabaseAccessClassification(
  current: SqliteStorageAvailability,
  event: Extract<
    SqliteStorageAvailabilityEvent,
    { type: typeof SqliteStorageAvailabilityEventType.walletDatabaseAccessFailureReported }
  >,
): SqliteStorageAvailability {
  const rememberedFailure = rememberedFailureOf(current)
  if (
    rememberedFailure?.kind === 'unreadable' &&
    rememberedFailure.lastErrorMessage === event.lastErrorMessage
  ) {
    return markWalletDatabaseUnreadable(current, event.lastErrorMessage)
  }
  if (current.phase === 'classifyingAccessFailure') return current
  return {
    phase: 'classifyingAccessFailure',
    classification: {},
    rememberedFailure,
  }
}

function recordSqliteStorageOpenFailure(
  current: SqliteStorageAvailability,
  event: Extract<
    SqliteStorageAvailabilityEvent,
    { type: typeof SqliteStorageAvailabilityEventType.sqliteStorageOpenFailed }
  >,
): SqliteStorageAvailability {
  const openFailure: RememberedSqliteStorageFailure = {
    kind: 'unavailable',
    lastErrorMessage: event.lastErrorMessage,
    opfsLikelyUnsupported: event.opfsLikelyUnsupported,
  }
  if (current.phase === 'readingIntroduction' || current.phase === 'classifyingAccessFailure') {
    if (sameRememberedFailure(current.rememberedFailure, openFailure)) return current
    return { ...current, rememberedFailure: openFailure }
  }
  if (
    current.phase === 'unavailable' &&
    current.lastErrorMessage === event.lastErrorMessage &&
    current.opfsLikelyUnsupported === event.opfsLikelyUnsupported
  ) {
    return current
  }
  return {
    phase: 'unavailable',
    lastErrorMessage: event.lastErrorMessage,
    opfsLikelyUnsupported: event.opfsLikelyUnsupported,
    databaseAccessFailureClassified: false,
  }
}

function markWalletDatabaseUnreadable(
  current: SqliteStorageAvailability,
  lastErrorMessage: string | null,
): SqliteStorageAvailability {
  if (current.phase === 'unreadable' && current.lastErrorMessage === lastErrorMessage) return current
  return { phase: 'unreadable', lastErrorMessage }
}

function classifyWalletDatabaseAsUnavailable(
  event: Extract<
    SqliteStorageAvailabilityEvent,
    { type: typeof SqliteStorageAvailabilityEventType.walletDatabaseAccessClassifiedAsUnavailable }
  >,
): SqliteStorageAvailability {
  return {
    phase: 'unavailable',
    lastErrorMessage: event.lastErrorMessage,
    opfsLikelyUnsupported: event.opfsLikelyUnsupported,
    databaseAccessFailureClassified: true,
  }
}

function keepUnavailableWalletDatabase(
  current: SqliteStorageAvailability,
): SqliteStorageAvailability {
  if (current.phase !== 'classifyingAccessFailure') return current
  if (current.rememberedFailure?.kind !== 'unavailable') return current
  return {
    phase: 'unavailable',
    lastErrorMessage: current.rememberedFailure.lastErrorMessage,
    opfsLikelyUnsupported: current.rememberedFailure.opfsLikelyUnsupported,
    databaseAccessFailureClassified: true,
  }
}

function rememberedFailureOf(
  availability: SqliteStorageAvailability,
): RememberedSqliteStorageFailure | null {
  switch (availability.phase) {
    case 'available':
      return null
    case 'readingIntroduction':
    case 'classifyingAccessFailure':
      return availability.rememberedFailure
    case 'unavailable':
      return {
        kind: 'unavailable',
        lastErrorMessage: availability.lastErrorMessage,
        opfsLikelyUnsupported: availability.opfsLikelyUnsupported,
      }
    case 'unreadable':
      return { kind: 'unreadable', lastErrorMessage: availability.lastErrorMessage }
  }
}

function sameRememberedFailure(
  current: RememberedSqliteStorageFailure | null,
  next: RememberedSqliteStorageFailure | null,
): boolean {
  if (current == null || next == null) return current == null && next == null
  if (current.kind !== next.kind) return false
  if (current.lastErrorMessage !== next.lastErrorMessage) return false
  if (current.kind === 'unavailable' && next.kind === 'unavailable') {
    return current.opfsLikelyUnsupported === next.opfsLikelyUnsupported
  }
  return true
}
