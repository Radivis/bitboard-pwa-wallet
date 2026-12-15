import { beforeEach, describe, expect, it, vi } from 'vitest'
import { proxyMarker } from 'comlink'

const syncWithOperator = vi.fn()
const scheduleBackgroundKeyDiscovery = vi.fn()
const scheduleBackgroundFullVtxoReconcile = vi.fn()
const setOnBackgroundFullReconcileFinished = vi.fn()
const migrateDeprecatedSignerVtxos = vi.fn()
const getAutonomousModeStatus = vi.fn()
const hasOpenSession = vi.fn()
const refreshArkadeStoreFromLoadedWasm = vi.fn()
const orchestrateArkadeSave = vi.fn()
const loadPhaseRef = vi.hoisted(() => ({ phase: 'loaded' as string }))

vi.mock('@/workers/arkade-factory', () => ({
  getArkadeWorker: () => ({
    syncWithOperator,
    scheduleBackgroundKeyDiscovery,
    scheduleBackgroundFullVtxoReconcile,
    setOnBackgroundFullReconcileFinished,
    migrateDeprecatedSignerVtxos,
    getAutonomousModeStatus,
    hasOpenSession,
    setUnilateralExitJob: vi.fn(async () => {}),
    setUnilateralExitAutomationPrefs: vi.fn(async () => {}),
    setUnilateralExitFailure: vi.fn(async () => {}),
    setUnilateralExitFrontendPersistence: vi.fn(async () => {}),
    getUnilateralExitFrontendPersistence: vi.fn(async () => null),
  }),
}))

vi.mock('@/lib/arkade/arkade-persistence-store-sync', () => ({
  refreshArkadeStoreFromLoadedWasm: (...args: unknown[]) =>
    refreshArkadeStoreFromLoadedWasm(...args),
}))

vi.mock('@/lib/arkade/arkade-utils', () => ({
  isArkadeActiveForNetworkMode: () => true,
}))

vi.mock('@/lib/arkade/arkade-endpoints', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/arkade/arkade-endpoints')>()
  return {
    ...actual,
    isArkadeSupportedNetworkMode: () => true,
  }
})

vi.mock('@/lib/wallet/lifecycle/arkade-load-lifecycle-orchestrator', () => ({
  getArkadeLoadLifecycleSnapshot: () => ({ loadPhase: loadPhaseRef.phase, networkMode: 'mutinynet', errorMessage: null }),
}))

vi.mock('@/lib/wallet/lifecycle/arkade-save-lifecycle-orchestrator', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@/lib/wallet/lifecycle/arkade-save-lifecycle-orchestrator')
  >()
  return {
    ...actual,
    orchestrateArkadeSave: (...args: unknown[]) => orchestrateArkadeSave(...args),
    configureArkadeSaveForLoadedRail: actual.configureArkadeSaveForLoadedRail,
  }
})

import {
  awaitArkadeSyncQuiescence,
  configureArkadeSyncForLoadedRail,
  forceResetArkadeSyncLifecycleForTeardown,
  getArkadeSyncLifecycleSnapshot,
  orchestrateArkadeSyncThenSave,
  resetArkadeSyncLifecycleStateForTests,
  scheduleBackgroundArkadeOperatorSync,
} from '@/lib/wallet/lifecycle/arkade-sync-lifecycle-orchestrator'
import { isWalletWriterLockHeld, withWalletWriterLock } from '@/lib/shared/opfs-writer-lock'
import { ARKADE_BACKGROUND_OPERATOR_SYNC_MIN_INTERVAL_MS } from '@/lib/arkade/arkade-sync-timings'
import { useWalletStore } from '@/stores/walletStore'
import type { ArkadeSignerMigrationResult } from '@/workers/arkade-api'
import {
  persistActiveUnilateralExitJob,
  useUnilateralExitLifecyclePersistenceStore,
} from '@/lib/wallet/lifecycle/unilateral-exit-lifecycle-persistence'

function completeMigrationResult(): ArkadeSignerMigrationResult {
  return {
    vtxoLeg: {
      migratedCount: 1,
      migratedSats: 1_000,
      deferredCount: 0,
      deferredSats: 0,
      oversizedCount: 0,
      oversizedSats: 0,
    },
    boardingLeg: {
      migratedCount: 0,
      migratedSats: 0,
      deferredCount: 0,
      deferredSats: 0,
      oversizedCount: 0,
      oversizedSats: 0,
    },
    passCount: 1,
    migrationComplete: true,
    passCapReached: false,
    remainingPreCutoffVtxoCount: 0,
    remainingPreCutoffSats: 0,
    remainingPreCutoffBoardingCount: 0,
    settleTxids: ['abc'],
  }
}

const syncParams = {
  walletId: 1,
  networkMode: 'mutinynet' as const,
  arkadeAccountId: 'conn-1',
  syncKind: 'manual' as const,
}

describe('arkade-sync-lifecycle-orchestrator', () => {
  beforeEach(() => {
    vi.useRealTimers()
    resetArkadeSyncLifecycleStateForTests()
    vi.clearAllMocks()
    loadPhaseRef.phase = 'loaded'
    syncWithOperator.mockResolvedValue({})
    migrateDeprecatedSignerVtxos.mockResolvedValue(completeMigrationResult())
    refreshArkadeStoreFromLoadedWasm.mockResolvedValue(undefined)
    orchestrateArkadeSave.mockResolvedValue(undefined)
    configureArkadeSyncForLoadedRail({
      walletId: 1,
      networkMode: 'mutinynet',
      arkadeAccountId: 'conn-1',
    })
    getAutonomousModeStatus.mockResolvedValue({ active: false })
    hasOpenSession.mockResolvedValue(true)
    useWalletStore.setState({ activeWalletId: 1 })
    useUnilateralExitLifecyclePersistenceStore.setState({ jobsByKey: {} })
  })

  it('releases the wallet writer lock when teardown abandons a hung operator sync', async () => {
    let rejectOperatorSync: (error: Error) => void = () => {}
    syncWithOperator.mockReturnValue(
      new Promise((_resolve, reject) => {
        rejectOperatorSync = reject
      }),
    )

    const syncPromise = orchestrateArkadeSyncThenSave({
      ...syncParams,
      awaitCompletion: false,
      throwOnError: false,
    })

    await vi.waitFor(() => {
      expect(syncWithOperator).toHaveBeenCalled()
    })

    forceResetArkadeSyncLifecycleForTeardown()

    let writerLockAcquiredAfterTeardown = false
    await withWalletWriterLock(async () => {
      writerLockAcquiredAfterTeardown = true
    })

    expect(writerLockAcquiredAfterTeardown).toBe(true)
    expect(orchestrateArkadeSave).not.toHaveBeenCalled()
    expect(getArkadeSyncLifecycleSnapshot().syncPhase).toBe('not-configured')

    rejectOperatorSync(new Error('operator sync abandoned'))
    await syncPromise
  })

  it('keeps the writer lock until a torn-down save finishes', async () => {
    let releaseSave: () => void = () => {}
    orchestrateArkadeSave.mockReturnValue(
      new Promise<void>((resolve) => {
        releaseSave = resolve
      }),
    )

    const syncPromise = orchestrateArkadeSyncThenSave({
      ...syncParams,
      awaitCompletion: false,
      throwOnError: false,
    })

    await vi.waitFor(() => {
      expect(orchestrateArkadeSave).toHaveBeenCalled()
    })

    forceResetArkadeSyncLifecycleForTeardown()

    expect(isWalletWriterLockHeld()).toBe(true)
    expect(getArkadeSyncLifecycleSnapshot().syncPhase).toBe('not-configured')

    releaseSave()
    await syncPromise

    expect(isWalletWriterLockHeld()).toBe(false)
  })

  it('skips sync and save when the open session belongs to another wallet', async () => {
    hasOpenSession.mockResolvedValue(false)

    await orchestrateArkadeSyncThenSave(syncParams)

    expect(syncWithOperator).not.toHaveBeenCalled()
    expect(orchestrateArkadeSave).not.toHaveBeenCalled()
    expect(getArkadeSyncLifecycleSnapshot().syncPhase).not.toBe('sync-error')
  })

  it('sync rejected while loadPhase loading', async () => {
    loadPhaseRef.phase = 'loading'

    await expect(orchestrateArkadeSyncThenSave(syncParams)).rejects.toThrow(
      'Arkade sync cannot start while load is in progress',
    )
  })

  it('sync success syncing to not-syncing before save', async () => {
    const phases: string[] = []
    orchestrateArkadeSave.mockImplementation(async () => {
      phases.push(`save:${getArkadeSyncLifecycleSnapshot().syncPhase}`)
    })

    await orchestrateArkadeSyncThenSave(syncParams)

    expect(syncWithOperator).toHaveBeenCalled()
    expect(getArkadeSyncLifecycleSnapshot().syncPhase).toBe('not-syncing')
    expect(phases).toEqual(['save:not-syncing'])
    expect(orchestrateArkadeSave).toHaveBeenCalled()
  })

  it('sync failure sets sync-error without save and still refreshes the dashboard', async () => {
    syncWithOperator.mockRejectedValue(new Error('operator down'))

    await expect(orchestrateArkadeSyncThenSave(syncParams)).rejects.toThrow('operator down')
    expect(refreshArkadeStoreFromLoadedWasm).toHaveBeenCalledWith('conn-1', 1)
    expect(getArkadeSyncLifecycleSnapshot()).toEqual({
      syncPhase: 'sync-error',
      railScope: {
        walletId: 1,
        networkMode: 'mutinynet',
        arkadeAccountId: 'conn-1',
      },
      errorMessage: 'operator down',
      warningMessages: [],
    })
    expect(orchestrateArkadeSave).not.toHaveBeenCalled()
  })

  it('operator failure keeps the operator message when the live refresh also fails', async () => {
    syncWithOperator.mockRejectedValue(new Error('operator down'))
    refreshArkadeStoreFromLoadedWasm.mockRejectedValue(new Error('esplora down'))

    await expect(orchestrateArkadeSyncThenSave(syncParams)).rejects.toThrow('operator down')
    expect(getArkadeSyncLifecycleSnapshot().errorMessage).toBe('operator down')
    expect(getArkadeSyncLifecycleSnapshot().syncPhase).toBe('sync-error')
    expect(orchestrateArkadeSave).not.toHaveBeenCalled()
  })

  it('duplicate sync coalesces', async () => {
    let resolveSync!: () => void
    const syncGate = new Promise<void>((resolve) => {
      resolveSync = resolve
    })
    syncWithOperator.mockImplementation(async () => {
      await syncGate
      return {}
    })

    const first = orchestrateArkadeSyncThenSave(syncParams)
    const second = orchestrateArkadeSyncThenSave(syncParams)

    await vi.waitFor(() =>
      expect(getArkadeSyncLifecycleSnapshot().syncPhase).toBe('syncing'),
    )
    resolveSync!()
    await Promise.all([first, second])

    expect(syncWithOperator).toHaveBeenCalledTimes(1)
  })

  it('does not retrigger dashboard poll every debounce while a sync is in flight', async () => {
    vi.useFakeTimers()
    try {
      useWalletStore.setState({
        activeWalletId: 1,
        activeArkadeAccountId: 'conn-1',
        networkMode: 'mutinynet',
      })

      let resolveSync!: () => void
      const syncGate = new Promise<void>((resolve) => {
        resolveSync = resolve
      })
      syncWithOperator.mockImplementation(async () => {
        await syncGate
        return {}
      })

      scheduleBackgroundArkadeOperatorSync()
      await vi.advanceTimersByTimeAsync(400)
      await vi.waitFor(() => expect(syncWithOperator).toHaveBeenCalledTimes(1))

      for (let i = 0; i < 20; i += 1) {
        scheduleBackgroundArkadeOperatorSync()
        await vi.advanceTimersByTimeAsync(400)
      }
      expect(syncWithOperator).toHaveBeenCalledTimes(1)

      resolveSync!()
      await vi.advanceTimersByTimeAsync(0)
      await Promise.resolve()
      await vi.advanceTimersByTimeAsync(ARKADE_BACKGROUND_OPERATOR_SYNC_MIN_INTERVAL_MS)
      await vi.waitFor(() => expect(syncWithOperator).toHaveBeenCalledTimes(2))
    } finally {
      vi.useRealTimers()
    }
  })

  it('skips dashboard poll while autonomous mode is active', async () => {
    vi.useFakeTimers()
    try {
      useWalletStore.setState({
        activeWalletId: 1,
        activeArkadeAccountId: 'conn-1',
        networkMode: 'mutinynet',
      })
      getAutonomousModeStatus.mockResolvedValue({ active: true })

      scheduleBackgroundArkadeOperatorSync()
      await vi.advanceTimersByTimeAsync(400)
      await Promise.resolve()
      expect(syncWithOperator).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not skip dashboard poll for an active unilateral-exit job while autonomous mode is off', async () => {
    vi.useFakeTimers()
    try {
      useWalletStore.setState({
        activeWalletId: 1,
        activeArkadeAccountId: 'conn-1',
        networkMode: 'mutinynet',
      })
      getAutonomousModeStatus.mockResolvedValue({ active: false })
      persistActiveUnilateralExitJob(
        { walletId: 1, networkMode: 'mutinynet', arkadeAccountId: 'conn-1' },
        [{ txid: 'aa'.repeat(32), vout: 0 }],
      )

      scheduleBackgroundArkadeOperatorSync()
      await vi.advanceTimersByTimeAsync(400)
      await vi.waitFor(() => expect(syncWithOperator).toHaveBeenCalledTimes(1))
    } finally {
      vi.useRealTimers()
    }
  })

  it('awaitArkadeSyncQuiescence propagates sync errors', async () => {
    let rejectSync!: (error: Error) => void
    syncWithOperator.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectSync = reject
        }),
    )

    const syncPromise = orchestrateArkadeSyncThenSave(syncParams)
    await vi.waitFor(() =>
      expect(getArkadeSyncLifecycleSnapshot().syncPhase).toBe('syncing'),
    )
    const quiescencePromise = awaitArkadeSyncQuiescence()
    rejectSync(new Error('operator down'))

    await expect(syncPromise).rejects.toThrow('operator down')
    await expect(quiescencePromise).rejects.toThrow('operator down')
    expect(getArkadeSyncLifecycleSnapshot()).toEqual({
      syncPhase: 'sync-error',
      railScope: {
        walletId: 1,
        networkMode: 'mutinynet',
        arkadeAccountId: 'conn-1',
      },
      errorMessage: 'operator down',
      warningMessages: [],
    })
  })

  it('key discovery failure sets warning without sync-error', async () => {
    syncWithOperator.mockResolvedValue({
      keyDiscoveryWarning:
        'Offchain receive keys could not be refreshed: indexer timeout. Balance may be incomplete until the next successful sync.',
    })

    await orchestrateArkadeSyncThenSave(syncParams)

    expect(getArkadeSyncLifecycleSnapshot()).toEqual({
      syncPhase: 'not-syncing',
      railScope: {
        walletId: 1,
        networkMode: 'mutinynet',
        arkadeAccountId: 'conn-1',
      },
      errorMessage: null,
      warningMessages: [
        'Offchain receive keys could not be refreshed: indexer timeout. Balance may be incomplete until the next successful sync.',
      ],
    })
    expect(orchestrateArkadeSave).toHaveBeenCalled()
  })

  it('successful sync clears previous warning', async () => {
    syncWithOperator.mockResolvedValueOnce({
      keyDiscoveryWarning: 'stale warning',
    })
    await orchestrateArkadeSyncThenSave(syncParams)
    syncWithOperator.mockResolvedValueOnce({})
    await orchestrateArkadeSyncThenSave(syncParams)

    expect(getArkadeSyncLifecycleSnapshot().warningMessages).toEqual([])
  })

  it('keeps key discovery and exiting VTXO warnings as separate messages', async () => {
    syncWithOperator.mockResolvedValue({
      keyDiscoveryWarning: 'key warning',
      exitingVtxoWarning: 'exit warning',
    })

    await orchestrateArkadeSyncThenSave(syncParams)

    expect(getArkadeSyncLifecycleSnapshot().warningMessages).toEqual([
      'key warning',
      'exit warning',
    ])

    const onFinished = setOnBackgroundFullReconcileFinished.mock.lastCall?.[0] as
      | ((outcome: { ok: boolean; keyDiscoveryCompleted?: boolean }) => Promise<void>)
      | undefined
    await onFinished?.({ ok: true, keyDiscoveryCompleted: true })
    expect(getArkadeSyncLifecycleSnapshot().warningMessages).toEqual(['exit warning'])
  })

  it('signerMigration runs migrate before save and sync when complete', async () => {
    const callOrder: string[] = []
    migrateDeprecatedSignerVtxos.mockImplementation(async () => {
      callOrder.push('migrate')
      return completeMigrationResult()
    })
    syncWithOperator.mockImplementation(async () => {
      callOrder.push('sync')
    })
    orchestrateArkadeSave.mockImplementation(async () => {
      callOrder.push('save')
    })

    await orchestrateArkadeSyncThenSave({
      ...syncParams,
      syncKind: 'signerMigration',
    })

    expect(callOrder).toEqual(['migrate', 'save', 'sync'])
    expect(refreshArkadeStoreFromLoadedWasm).toHaveBeenCalledWith('conn-1', 1)
  })

  it('coalesced signerMigration returns migration result to all callers', async () => {
    let resolveMigrate!: () => void
    const migrateGate = new Promise<void>((resolve) => {
      resolveMigrate = resolve
    })
    const incompleteResult = {
      ...completeMigrationResult(),
      migrationComplete: false,
      remainingPreCutoffVtxoCount: 2,
      remainingPreCutoffSats: 40_000,
    }
    migrateDeprecatedSignerVtxos.mockImplementation(async () => {
      await migrateGate
      return incompleteResult
    })

    const signerMigrationParams = {
      ...syncParams,
      syncKind: 'signerMigration' as const,
    }
    const first = orchestrateArkadeSyncThenSave(signerMigrationParams)
    const second = orchestrateArkadeSyncThenSave(signerMigrationParams)

    await vi.waitFor(() =>
      expect(getArkadeSyncLifecycleSnapshot().syncPhase).toBe('syncing'),
    )
    resolveMigrate!()
    const [firstResult, secondResult] = await Promise.all([first, second])

    expect(migrateDeprecatedSignerVtxos).toHaveBeenCalledTimes(1)
    expect(firstResult).toMatchObject({ migrationComplete: false })
    expect(secondResult).toMatchObject({ migrationComplete: false })
  })

  it('signerMigration skips save when migration is incomplete', async () => {
    migrateDeprecatedSignerVtxos.mockResolvedValueOnce({
      ...completeMigrationResult(),
      migrationComplete: false,
      remainingPreCutoffVtxoCount: 1,
      remainingPreCutoffSats: 5_000,
    })

    const result = await orchestrateArkadeSyncThenSave({
      ...syncParams,
      syncKind: 'signerMigration',
    })

    expect(result).toMatchObject({ migrationComplete: false })
    expect(orchestrateArkadeSave).not.toHaveBeenCalled()
    expect(syncWithOperator).toHaveBeenCalled()
  })

  it('signerMigration saves after complete migrate even when post-migration operator sync fails', async () => {
    syncWithOperator.mockRejectedValueOnce(new Error('operator vtxos down'))

    await orchestrateArkadeSyncThenSave({
      ...syncParams,
      syncKind: 'signerMigration',
    })

    expect(migrateDeprecatedSignerVtxos).toHaveBeenCalled()
    expect(orchestrateArkadeSave).toHaveBeenCalled()
    expect(syncWithOperator).toHaveBeenCalled()
    expect(getArkadeSyncLifecycleSnapshot()).toEqual({
      syncPhase: 'sync-error',
      railScope: {
        walletId: 1,
        networkMode: 'mutinynet',
        arkadeAccountId: 'conn-1',
      },
      errorMessage: 'operator vtxos down',
      warningMessages: [],
    })
  })

  it('signerMigration still throws when cooperative migration fails', async () => {
    migrateDeprecatedSignerVtxos.mockRejectedValueOnce(
      new Error('Arkade client error: failed to get VTXOs for addresses: request failed'),
    )

    await expect(
      orchestrateArkadeSyncThenSave({
        ...syncParams,
        syncKind: 'signerMigration',
        throwOnError: true,
      }),
    ).rejects.toThrow(/failed to get VTXOs for addresses/)

    expect(orchestrateArkadeSave).not.toHaveBeenCalled()
    expect(syncWithOperator).not.toHaveBeenCalled()
  })

  it('manual_and_signer_migration_schedule_background_full', async () => {
    syncWithOperator.mockResolvedValue({ fullReconcileDue: true })
    const rail = {
      walletId: 1,
      networkMode: 'signet' as const,
      arkadeAccountId: 'conn-1',
    }

    await orchestrateArkadeSyncThenSave(syncParams)
    expect(syncWithOperator).toHaveBeenCalledWith(true)
    expect(scheduleBackgroundFullVtxoReconcile).toHaveBeenCalledTimes(1)

    resetArkadeSyncLifecycleStateForTests()
    configureArkadeSyncForLoadedRail(rail)
    syncWithOperator.mockClear()
    scheduleBackgroundFullVtxoReconcile.mockClear()
    await orchestrateArkadeSyncThenSave({ ...syncParams, syncKind: 'signerMigration' })
    expect(syncWithOperator).toHaveBeenCalledWith(true)
    expect(scheduleBackgroundFullVtxoReconcile).toHaveBeenCalledTimes(1)

    resetArkadeSyncLifecycleStateForTests()
    configureArkadeSyncForLoadedRail(rail)
    syncWithOperator.mockClear()
    scheduleBackgroundFullVtxoReconcile.mockClear()
    syncWithOperator.mockResolvedValue({ fullReconcileDue: false })
    await orchestrateArkadeSyncThenSave({ ...syncParams, syncKind: 'dashboardPoll' })
    expect(syncWithOperator).toHaveBeenCalledWith(false)
    expect(scheduleBackgroundFullVtxoReconcile).not.toHaveBeenCalled()

    resetArkadeSyncLifecycleStateForTests()
    configureArkadeSyncForLoadedRail(rail)
    syncWithOperator.mockClear()
    scheduleBackgroundFullVtxoReconcile.mockClear()
    await orchestrateArkadeSyncThenSave({ ...syncParams, syncKind: 'postLoad' })
    expect(syncWithOperator).toHaveBeenCalledWith(false)
    expect(scheduleBackgroundFullVtxoReconcile).not.toHaveBeenCalled()
  })

  it('dashboard_poll_does_not_await_background_full_reconcile', async () => {
    syncWithOperator.mockResolvedValue({ fullReconcileDue: true })
    let backgroundResolved = false
    scheduleBackgroundFullVtxoReconcile.mockImplementation(
      () =>
        new Promise<void>(() => {
          backgroundResolved = false
        }).then(() => {
          backgroundResolved = true
        }),
    )

    await orchestrateArkadeSyncThenSave({
      ...syncParams,
      syncKind: 'dashboardPoll',
    })

    expect(scheduleBackgroundFullVtxoReconcile).toHaveBeenCalledTimes(1)
    expect(getArkadeSyncLifecycleSnapshot().syncPhase).toBe('not-syncing')
    expect(backgroundResolved).toBe(false)
    expect(orchestrateArkadeSave).toHaveBeenCalledTimes(1)
  })

  it('await_arkade_sync_quiescence_does_not_wait_for_background_full', async () => {
    syncWithOperator.mockResolvedValue({ fullReconcileDue: true })
    scheduleBackgroundFullVtxoReconcile.mockReturnValue(new Promise(() => {}))

    await orchestrateArkadeSyncThenSave({
      ...syncParams,
      syncKind: 'dashboardPoll',
    })

    await expect(awaitArkadeSyncQuiescence()).resolves.toBeUndefined()
  })

  it('registers the background reconcile callback as a Comlink proxy', async () => {
    await orchestrateArkadeSyncThenSave(syncParams)

    const onFinished = setOnBackgroundFullReconcileFinished.mock.lastCall?.[0] as
      | Record<PropertyKey, unknown>
      | undefined
    expect(onFinished?.[proxyMarker]).toBe(true)
  })

  it('background reconcile warning is replaced and cleared only when it is still current', async () => {
    await orchestrateArkadeSyncThenSave(syncParams)
    const onFinished = setOnBackgroundFullReconcileFinished.mock.lastCall?.[0] as
      | ((outcome: { ok: boolean; warningMessage?: string }) => Promise<void>)
      | undefined
    expect(onFinished).toEqual(expect.any(Function))

    await onFinished?.({ ok: false, warningMessage: 'first reconcile failure' })
    await onFinished?.({ ok: false, warningMessage: 'second reconcile failure' })
    expect(getArkadeSyncLifecycleSnapshot().warningMessages).toEqual([
      'second reconcile failure',
    ])

    await onFinished?.({ ok: true })
    expect(getArkadeSyncLifecycleSnapshot().warningMessages).toEqual([])

    await onFinished?.({ ok: false, warningMessage: 'reconcile failed' })
    syncWithOperator.mockResolvedValueOnce({
      keyDiscoveryWarning: 'keys still stale',
    })
    await orchestrateArkadeSyncThenSave(syncParams)
    expect(getArkadeSyncLifecycleSnapshot().warningMessages).toEqual([
      'keys still stale',
      'reconcile failed',
    ])
    await onFinished?.({ ok: true })
    expect(getArkadeSyncLifecycleSnapshot().warningMessages).toEqual(['keys still stale'])
  })

  it('operator-trust-pending background reconcile keeps the reconcile warning and still saves', async () => {
    await orchestrateArkadeSyncThenSave(syncParams)
    const onFinished = setOnBackgroundFullReconcileFinished.mock.lastCall?.[0] as
      | ((
          outcome: {
            ok: boolean
            warningMessage?: string
            operatorTrustPending?: boolean
          },
        ) => Promise<void>)
      | undefined

    await onFinished?.({ ok: false, warningMessage: 'reconcile failed' })
    refreshArkadeStoreFromLoadedWasm.mockClear()
    orchestrateArkadeSave.mockClear()

    await onFinished?.({ ok: true, operatorTrustPending: true })

    expect(getArkadeSyncLifecycleSnapshot().warningMessages).toEqual(['reconcile failed'])
    expect(refreshArkadeStoreFromLoadedWasm).toHaveBeenCalledWith('conn-1', 1)
    expect(orchestrateArkadeSave).toHaveBeenCalled()
  })

  it('post-load and manual schedule background key discovery without waiting', async () => {
    syncWithOperator.mockResolvedValue({
      skippedKeyDiscovery: true,
      fullReconcileDue: true,
    })
    let backgroundResolved = false
    scheduleBackgroundKeyDiscovery.mockImplementation(
      () =>
        new Promise<void>(() => {
          backgroundResolved = false
        }).then(() => {
          backgroundResolved = true
        }),
    )

    await orchestrateArkadeSyncThenSave({ ...syncParams, syncKind: 'postLoad' })
    expect(scheduleBackgroundKeyDiscovery).toHaveBeenCalledTimes(1)
    expect(scheduleBackgroundKeyDiscovery).toHaveBeenCalledWith(true)
    expect(scheduleBackgroundFullVtxoReconcile).not.toHaveBeenCalled()
    expect(getArkadeSyncLifecycleSnapshot().syncPhase).toBe('not-syncing')
    expect(backgroundResolved).toBe(false)

    scheduleBackgroundKeyDiscovery.mockClear()
    await orchestrateArkadeSyncThenSave({ ...syncParams, syncKind: 'postLoad' })
    expect(scheduleBackgroundKeyDiscovery).not.toHaveBeenCalled()

    await orchestrateArkadeSyncThenSave({ ...syncParams, syncKind: 'manual' })
    expect(scheduleBackgroundKeyDiscovery).toHaveBeenCalledWith(true)

    scheduleBackgroundKeyDiscovery.mockClear()
    await orchestrateArkadeSyncThenSave({
      ...syncParams,
      syncKind: 'dashboardPoll',
    })
    expect(scheduleBackgroundKeyDiscovery).not.toHaveBeenCalled()
  })

  it('an autonomous skip leaves the key-discovery warning in place', async () => {
    syncWithOperator.mockResolvedValue({ skippedKeyDiscovery: true })
    await orchestrateArkadeSyncThenSave(syncParams)
    const onFinished = setOnBackgroundFullReconcileFinished.mock.lastCall?.[0] as
      | ((
          outcome: {
            ok: boolean
            warningMessage?: string
            keyDiscoveryFailed?: boolean
            keyDiscoveryCompleted?: boolean
            skippedAutonomous?: boolean
            exitingVtxoWarning?: string
          },
        ) => Promise<void>)
      | undefined

    await onFinished?.({
      ok: false,
      keyDiscoveryFailed: true,
      warningMessage: 'Offchain receive keys could not be refreshed: indexer timeout',
    })
    await onFinished?.({ ok: true, skippedAutonomous: true })
    expect(getArkadeSyncLifecycleSnapshot().warningMessages).toEqual([
      'Offchain receive keys could not be refreshed: indexer timeout',
    ])
    expect(getArkadeSyncLifecycleSnapshot().syncPhase).toBe('not-syncing')
  })

  it('a background catch-up warning is shown without clearing a key-discovery failure', async () => {
    syncWithOperator.mockResolvedValue({ skippedKeyDiscovery: true })
    await orchestrateArkadeSyncThenSave(syncParams)
    const onFinished = setOnBackgroundFullReconcileFinished.mock.lastCall?.[0] as
      | ((
          outcome: {
            ok: boolean
            warningMessage?: string
            keyDiscoveryFailed?: boolean
            keyDiscoveryCompleted?: boolean
            exitingVtxoWarning?: string
          },
        ) => Promise<void>)
      | undefined

    await onFinished?.({
      ok: false,
      keyDiscoveryFailed: true,
      warningMessage: 'Offchain receive keys could not be refreshed: indexer timeout',
    })
    await onFinished?.({
      ok: true,
      keyDiscoveryCompleted: false,
      exitingVtxoWarning: 'an exiting VTXO could not be reconciled',
    })
    expect(getArkadeSyncLifecycleSnapshot().warningMessages).toEqual([
      'Offchain receive keys could not be refreshed: indexer timeout',
      'an exiting VTXO could not be reconciled',
    ])
  })

  it('failed background key discovery keeps its warning across a later light sync', async () => {
    syncWithOperator.mockResolvedValue({ skippedKeyDiscovery: true })
    await orchestrateArkadeSyncThenSave({ ...syncParams, syncKind: 'postLoad' })
    const onFinished = setOnBackgroundFullReconcileFinished.mock.lastCall?.[0] as
      | ((
          outcome: {
            ok: boolean
            warningMessage?: string
            keyDiscoveryFailed?: boolean
            keyDiscoveryCompleted?: boolean
          },
        ) => Promise<void>)
      | undefined

    await onFinished?.({
      ok: false,
      keyDiscoveryFailed: true,
      warningMessage: 'Offchain receive keys could not be refreshed: indexer timeout',
    })
    expect(getArkadeSyncLifecycleSnapshot().syncPhase).toBe('not-syncing')
    expect(getArkadeSyncLifecycleSnapshot().warningMessages).toEqual([
      'Offchain receive keys could not be refreshed: indexer timeout',
    ])

    await orchestrateArkadeSyncThenSave({ ...syncParams, syncKind: 'dashboardPoll' })
    expect(getArkadeSyncLifecycleSnapshot().warningMessages).toEqual([
      'Offchain receive keys could not be refreshed: indexer timeout',
    ])

    await onFinished?.({ ok: true, keyDiscoveryCompleted: true })
    expect(getArkadeSyncLifecycleSnapshot().warningMessages).toEqual([])
  })
})
