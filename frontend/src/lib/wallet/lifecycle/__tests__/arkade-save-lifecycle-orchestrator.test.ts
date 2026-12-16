import { beforeEach, describe, expect, it, vi } from 'vitest'

const saveLastSuccessfulOperatorSyncAtEncrypted = vi.fn()
const setLastOperatorSyncTime = vi.fn()
const invalidateArkadeDashboardQueries = vi.fn()
const awaitInFlightWalletSecretsWrites = vi.fn()

vi.mock('@/lib/arkade/arkade-encrypted-persistence-manager', () => ({
  saveLastSuccessfulOperatorSyncAtEncrypted: (...args: unknown[]) =>
    saveLastSuccessfulOperatorSyncAtEncrypted(...args),
}))

vi.mock('@/lib/arkade/arkade-dashboard-sync', () => ({
  invalidateArkadeDashboardQueries: (...args: unknown[]) =>
    invalidateArkadeDashboardQueries(...args),
}))

vi.mock('@/db/wallet-secrets-write-tracker', () => ({
  awaitInFlightWalletSecretsWrites: (...args: unknown[]) =>
    awaitInFlightWalletSecretsWrites(...args),
}))

vi.mock('@/stores/walletStore', () => ({
  useWalletStore: {
    getState: () => ({
      setLastOperatorSyncTime,
    }),
  },
}))

import {
  acknowledgeArkadeSaveErrorForForcedLock,
  awaitArkadeSaveQuiescence,
  forceResetArkadeSaveLifecycleForTeardown,
  getArkadeSaveLifecycleSnapshot,
  isArkadeSaveBlockingLock,
  orchestrateArkadeRetrySave,
  orchestrateArkadeSave,
  resetArkadeSaveLifecycleStateForTests,
} from '@/lib/wallet/lifecycle/arkade-save-lifecycle-orchestrator'

const saveParams = {
  walletId: 1,
  networkMode: 'mutinynet' as const,
  arkadeAccountId: 'conn-1',
}

describe('arkade-save-lifecycle-orchestrator', () => {
  beforeEach(() => {
    resetArkadeSaveLifecycleStateForTests()
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    saveLastSuccessfulOperatorSyncAtEncrypted.mockResolvedValue(undefined)
    awaitInFlightWalletSecretsWrites.mockResolvedValue(undefined)
  })

  it('save success transitions saving to not-saving', async () => {
    await orchestrateArkadeSave(saveParams)

    expect(getArkadeSaveLifecycleSnapshot().savePhase).toBe('not-saving')
    expect(saveLastSuccessfulOperatorSyncAtEncrypted).toHaveBeenCalled()
    expect(setLastOperatorSyncTime).toHaveBeenCalled()
    expect(invalidateArkadeDashboardQueries).toHaveBeenCalled()
  })

  it('save failure sets save-error', async () => {
    saveLastSuccessfulOperatorSyncAtEncrypted.mockRejectedValue(new Error('disk full'))

    await expect(orchestrateArkadeSave(saveParams)).rejects.toThrow('disk full')
    expect(getArkadeSaveLifecycleSnapshot().savePhase).toBe('save-error')
  })

  it('orchestrateArkadeRetrySave succeeds after save-error', async () => {
    saveLastSuccessfulOperatorSyncAtEncrypted.mockRejectedValueOnce(new Error('disk full'))
    await expect(orchestrateArkadeSave(saveParams)).rejects.toThrow()

    await orchestrateArkadeRetrySave()
    expect(getArkadeSaveLifecycleSnapshot().savePhase).toBe('not-saving')
  })

  it('keeps the save tracked when teardown resets the snapshot', async () => {
    let releaseSave: () => void = () => {}
    saveLastSuccessfulOperatorSyncAtEncrypted.mockReturnValue(
      new Promise<void>((resolve) => {
        releaseSave = () => resolve()
      }),
    )

    const saving = orchestrateArkadeSave(saveParams)
    await vi.waitFor(() => {
      expect(saveLastSuccessfulOperatorSyncAtEncrypted).toHaveBeenCalled()
    })

    forceResetArkadeSaveLifecycleForTeardown()

    let settled = false
    const tracked = saving.then(() => {
      settled = true
    })
    await Promise.resolve()
    expect(settled).toBe(false)
    expect(getArkadeSaveLifecycleSnapshot().savePhase).toBe('not-configured')

    let quiescenceSettled = false
    const waiting = awaitArkadeSaveQuiescence().then(() => {
      quiescenceSettled = true
    })
    await Promise.resolve()
    expect(quiescenceSettled).toBe(false)

    releaseSave()
    await tracked
    await waiting
    expect(setLastOperatorSyncTime).toHaveBeenCalled()
  })

  it('waits for in-flight secrets writes when teardown aborts the metadata call', async () => {
    let releaseWrites: () => void = () => {}
    awaitInFlightWalletSecretsWrites.mockReturnValue(
      new Promise<void>((resolve) => {
        releaseWrites = () => resolve()
      }),
    )
    saveLastSuccessfulOperatorSyncAtEncrypted.mockReturnValue(new Promise(() => {}))
    const teardown = new AbortController()

    const saving = orchestrateArkadeSave({
      ...saveParams,
      teardownSignal: teardown.signal,
    })
    await vi.waitFor(() => {
      expect(saveLastSuccessfulOperatorSyncAtEncrypted).toHaveBeenCalled()
    })

    teardown.abort()

    await vi.waitFor(() => {
      expect(awaitInFlightWalletSecretsWrites).toHaveBeenCalled()
    })
    let settled = false
    const tracked = saving.then(() => {
      settled = true
    })
    await Promise.resolve()
    expect(settled).toBe(false)
    expect(setLastOperatorSyncTime).not.toHaveBeenCalled()

    releaseWrites()
    await tracked
    expect(setLastOperatorSyncTime).not.toHaveBeenCalled()
    expect(invalidateArkadeDashboardQueries).not.toHaveBeenCalled()
    expect(getArkadeSaveLifecycleSnapshot().savePhase).toBe('not-saving')
  })

  it('acknowledgeArkadeSaveErrorForForcedLock clears block', async () => {
    saveLastSuccessfulOperatorSyncAtEncrypted.mockRejectedValue(new Error('disk full'))
    await expect(orchestrateArkadeSave(saveParams)).rejects.toThrow()
    expect(isArkadeSaveBlockingLock()).toBe(true)

    acknowledgeArkadeSaveErrorForForcedLock()
    expect(isArkadeSaveBlockingLock()).toBe(false)
  })
})
