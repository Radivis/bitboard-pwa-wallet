/**
 * SqliteStorage status for the wallet database.
 *
 * `readingIntroduction` and `classifyingAccessFailure` hide any failure already
 * found. A successful introduction read clears it. A failed read stays hidden
 * until the OPFS file check classifies it. A read that `/` stops watching
 * restores the failure it was hiding.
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
  introductionReadAbandoned: 'introductionReadAbandoned',
  walletDatabaseAccessFailureReported: 'walletDatabaseAccessFailureReported',
  sqliteStorageOpenFailed: 'sqliteStorageOpenFailed',
  accessFailureClassifiedAsUnreadable: 'accessFailureClassifiedAsUnreadable',
  accessFailureClassifiedAsUnavailable: 'accessFailureClassifiedAsUnavailable',
  accessFailureClassifiedAsRememberedUnavailable: 'accessFailureClassifiedAsRememberedUnavailable',
} as const

export type SqliteStorageAvailabilityEvent =
  | { type: typeof SqliteStorageAvailabilityEventType.introductionReadStarted }
  | { type: typeof SqliteStorageAvailabilityEventType.introductionReadSucceeded }
  | { type: typeof SqliteStorageAvailabilityEventType.introductionReadAbandoned }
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
      type: typeof SqliteStorageAvailabilityEventType.accessFailureClassifiedAsUnreadable
      lastErrorMessage: string | null
    }
  | {
      type: typeof SqliteStorageAvailabilityEventType.accessFailureClassifiedAsUnavailable
      lastErrorMessage: string | null
      opfsLikelyUnsupported: boolean
    }
  | { type: typeof SqliteStorageAvailabilityEventType.accessFailureClassifiedAsRememberedUnavailable }

export type SqliteStorageAvailabilityEventOf<
  EventType extends SqliteStorageAvailabilityEvent['type'],
> = Extract<SqliteStorageAvailabilityEvent, { type: EventType }>

export type WalletDatabaseAccessClassificationEvent = SqliteStorageAvailabilityEventOf<
  | typeof SqliteStorageAvailabilityEventType.accessFailureClassifiedAsUnreadable
  | typeof SqliteStorageAvailabilityEventType.accessFailureClassifiedAsUnavailable
  | typeof SqliteStorageAvailabilityEventType.accessFailureClassifiedAsRememberedUnavailable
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

export interface RememberedUnavailableFailure {
  kind: 'unavailable'
  lastErrorMessage: string | null
  opfsLikelyUnsupported: boolean
}

type RememberedSqliteStorageFailure =
  | RememberedUnavailableFailure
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
    case SqliteStorageAvailabilityEventType.introductionReadAbandoned:
      return abandonIntroductionRead(current)
    case SqliteStorageAvailabilityEventType.walletDatabaseAccessFailureReported:
      return beginWalletDatabaseAccessClassification(current, event)
    case SqliteStorageAvailabilityEventType.sqliteStorageOpenFailed:
      return recordSqliteStorageOpenFailure(current, event)
    case SqliteStorageAvailabilityEventType.accessFailureClassifiedAsUnreadable:
      return classifyAccessFailureAsUnreadable(current, event.lastErrorMessage)
    case SqliteStorageAvailabilityEventType.accessFailureClassifiedAsUnavailable:
      return classifyAccessFailureAsUnavailable(event)
    case SqliteStorageAvailabilityEventType.accessFailureClassifiedAsRememberedUnavailable:
      return classifyAccessFailureAsRememberedUnavailable(current)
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

export function isWalletDatabaseAccessFailureClassified(
  availability: SqliteStorageAvailability,
): boolean {
  return (
    availability.phase === 'unreadable' ||
    (availability.phase === 'unavailable' && availability.databaseAccessFailureClassified)
  )
}

/**
 * The `unavailable` failure an in-flight access check would keep when the wallet
 * file is absent. Null outside `classifyingAccessFailure`.
 */
export function rememberedUnavailableFailureOf(
  availability: SqliteStorageAvailability,
): RememberedUnavailableFailure | null {
  if (availability.phase !== 'classifyingAccessFailure') return null
  const { rememberedFailure } = availability
  return rememberedFailure?.kind === 'unavailable' ? rememberedFailure : null
}

function startIntroductionRead(current: SqliteStorageAvailability): SqliteStorageAvailability {
  if (current.phase === 'readingIntroduction') return current
  return { phase: 'readingIntroduction', rememberedFailure: rememberedFailureOf(current) }
}

function abandonIntroductionRead(current: SqliteStorageAvailability): SqliteStorageAvailability {
  if (current.phase !== 'readingIntroduction') return current
  return availabilityOfRememberedFailure(current.rememberedFailure)
}

function beginWalletDatabaseAccessClassification(
  current: SqliteStorageAvailability,
  event: SqliteStorageAvailabilityEventOf<
    typeof SqliteStorageAvailabilityEventType.walletDatabaseAccessFailureReported
  >,
): SqliteStorageAvailability {
  const rememberedFailure = rememberedFailureOf(current)
  if (
    rememberedFailure?.kind === 'unreadable' &&
    rememberedFailure.lastErrorMessage === event.lastErrorMessage
  ) {
    return classifyAccessFailureAsUnreadable(current, event.lastErrorMessage)
  }
  if (current.phase === 'classifyingAccessFailure') return current
  return { phase: 'classifyingAccessFailure', rememberedFailure }
}

function recordSqliteStorageOpenFailure(
  current: SqliteStorageAvailability,
  event: SqliteStorageAvailabilityEventOf<
    typeof SqliteStorageAvailabilityEventType.sqliteStorageOpenFailed
  >,
): SqliteStorageAvailability {
  const openFailure: RememberedUnavailableFailure = {
    kind: 'unavailable',
    lastErrorMessage: event.lastErrorMessage,
    opfsLikelyUnsupported: event.opfsLikelyUnsupported,
  }
  const openFailureAlreadyKnown = sameRememberedFailure(rememberedFailureOf(current), openFailure)
  if (current.phase === 'readingIntroduction' || current.phase === 'classifyingAccessFailure') {
    return openFailureAlreadyKnown ? current : { ...current, rememberedFailure: openFailure }
  }
  if (current.phase === 'unavailable' && openFailureAlreadyKnown) return current
  return {
    phase: 'unavailable',
    lastErrorMessage: event.lastErrorMessage,
    opfsLikelyUnsupported: event.opfsLikelyUnsupported,
    databaseAccessFailureClassified: false,
  }
}

function classifyAccessFailureAsUnreadable(
  current: SqliteStorageAvailability,
  lastErrorMessage: string | null,
): SqliteStorageAvailability {
  if (current.phase === 'unreadable' && current.lastErrorMessage === lastErrorMessage) return current
  return { phase: 'unreadable', lastErrorMessage }
}

function classifyAccessFailureAsUnavailable(
  event: SqliteStorageAvailabilityEventOf<
    typeof SqliteStorageAvailabilityEventType.accessFailureClassifiedAsUnavailable
  >,
): SqliteStorageAvailability {
  return {
    phase: 'unavailable',
    lastErrorMessage: event.lastErrorMessage,
    opfsLikelyUnsupported: event.opfsLikelyUnsupported,
    databaseAccessFailureClassified: true,
  }
}

function classifyAccessFailureAsRememberedUnavailable(
  current: SqliteStorageAvailability,
): SqliteStorageAvailability {
  const rememberedUnavailableFailure = rememberedUnavailableFailureOf(current)
  if (rememberedUnavailableFailure == null) return current
  return {
    phase: 'unavailable',
    lastErrorMessage: rememberedUnavailableFailure.lastErrorMessage,
    opfsLikelyUnsupported: rememberedUnavailableFailure.opfsLikelyUnsupported,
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

/** A restored `unavailable` failure counts as unclassified, like a fresh open failure. */
function availabilityOfRememberedFailure(
  rememberedFailure: RememberedSqliteStorageFailure | null,
): SqliteStorageAvailability {
  if (rememberedFailure == null) return initialSqliteStorageAvailability
  switch (rememberedFailure.kind) {
    case 'unavailable':
      return {
        phase: 'unavailable',
        lastErrorMessage: rememberedFailure.lastErrorMessage,
        opfsLikelyUnsupported: rememberedFailure.opfsLikelyUnsupported,
        databaseAccessFailureClassified: false,
      }
    case 'unreadable':
      return { phase: 'unreadable', lastErrorMessage: rememberedFailure.lastErrorMessage }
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
