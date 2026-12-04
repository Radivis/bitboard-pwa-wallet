import { beforeEach, describe, expect, it, vi } from 'vitest'

const applyLightningConnectionCommand = vi.fn()
const batchApplyNwcSnapshotPatches = vi.fn()
const invalidateLightningDashboardQueries = vi.fn()
const invalidateLightningSyncMetadataQueries = vi.fn()

vi.mock('@/lib/lightning/lightning-wallet-secrets', () => ({
  applyLightningConnectionCommand: (...args: unknown[]) =>
    applyLightningConnectionCommand(...args),
}))

vi.mock('@/lib/lightning/lightning-wallet-snapshot-persistence', () => ({
  batchApplyNwcSnapshotPatches: (...args: unknown[]) =>
    batchApplyNwcSnapshotPatches(...args),
}))

vi.mock('@/lib/lightning/lightning-dashboard-sync', () => ({
  invalidateLightningDashboardQueries: (...args: unknown[]) =>
    invalidateLightningDashboardQueries(...args),
  invalidateLightningSyncMetadataQueries: (...args: unknown[]) =>
    invalidateLightningSyncMetadataQueries(...args),
}))

const replaceConnectionsForWallet = vi.fn()

vi.mock('@/stores/lightningStore', () => ({
  useLightningStore: {
    getState: () => ({ replaceConnectionsForWallet }),
  },
}))

import type { ConnectedLightningWallet } from '@/lib/lightning/lightning-backend-service'
import {
  acknowledgeLightningSaveErrorForForcedLock,
  awaitLightningSaveQuiescence,
  getLightningSaveLifecycleSnapshot,
  isLightningSaveBlockingLock,
  orchestrateLightningRetrySave,
  orchestrateLightningSaveConnections,
  orchestrateLightningSaveSnapshotPatches,
  resetLightningSaveLifecycleStateForTests,
} from '@/lib/wallet/lifecycle/lightning-save-lifecycle-orchestrator'

const railScope = {
  walletId: 1,
  networkMode: 'signet' as const,
}

function connectedWalletFixture(id: string): ConnectedLightningWallet {
  return {
    id,
    walletId: railScope.walletId,
    label: id,
    networkMode: 'signet',
    config: { type: 'nwc' },
    createdAt: '2020-01-01T00:00:00.000Z',
  }
}

describe('lightning-save-lifecycle-orchestrator', () => {
  beforeEach(() => {
    resetLightningSaveLifecycleStateForTests()
    vi.clearAllMocks()
    applyLightningConnectionCommand.mockResolvedValue([])
    batchApplyNwcSnapshotPatches.mockResolvedValue(undefined)
  })

  it('save snapshot patches success transitions saving to not-saving', async () => {
    await orchestrateLightningSaveSnapshotPatches({
      ...railScope,
      patches: [{ connectionId: 'conn-1', balance: { balanceSats: 1000, balanceUpdatedAt: '2020-01-01T00:00:00.000Z' } }],
    })

    expect(getLightningSaveLifecycleSnapshot().savePhase).toBe('not-saving')
    expect(batchApplyNwcSnapshotPatches).toHaveBeenCalled()
    expect(invalidateLightningSyncMetadataQueries).toHaveBeenCalled()
    expect(invalidateLightningDashboardQueries).not.toHaveBeenCalled()
  })

  it('save snapshot patches can refresh full dashboard queries when requested', async () => {
    await orchestrateLightningSaveSnapshotPatches({
      ...railScope,
      patches: [{ connectionId: 'conn-1', balance: { balanceSats: 1000, balanceUpdatedAt: '2020-01-01T00:00:00.000Z' } }],
      refreshDashboardQueriesAfterSave: true,
    })

    expect(invalidateLightningDashboardQueries).toHaveBeenCalled()
    expect(invalidateLightningSyncMetadataQueries).not.toHaveBeenCalled()
  })

  it('successful connection save is not available to retry', async () => {
    const connectionString =
      'nostr+walletconnect://retry-secret?relay=wss%3A%2F%2Frelay.example.com&secret=retry-secret'
    await orchestrateLightningSaveConnections({
      ...railScope,
      command: {
        kind: 'add',
        connection: {
          id: 'conn-new',
          label: 'Hub',
          networkMode: 'signet',
          connectionString,
          createdAt: '2020-01-01T00:00:00.000Z',
        },
      },
    })

    await expect(orchestrateLightningRetrySave()).rejects.toThrow('No Lightning save to retry')
    expect(applyLightningConnectionCommand).toHaveBeenCalledTimes(1)
  })

  it('a second connection command while one is saving is still stored', async () => {
    let releaseFirstSave: () => void = () => undefined
    applyLightningConnectionCommand.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseFirstSave = () => resolve([])
        }),
    )

    const firstSave = orchestrateLightningSaveConnections({
      ...railScope,
      command: { kind: 'remove', connectionId: 'conn-1' },
    })
    await vi.waitFor(() => expect(applyLightningConnectionCommand).toHaveBeenCalledTimes(1))
    const secondSave = orchestrateLightningSaveConnections({
      ...railScope,
      command: { kind: 'remove', connectionId: 'conn-2' },
    })
    releaseFirstSave()
    await Promise.all([firstSave, secondSave])

    expect(applyLightningConnectionCommand).toHaveBeenCalledTimes(2)
    expect(applyLightningConnectionCommand).toHaveBeenLastCalledWith({
      walletId: railScope.walletId,
      command: { kind: 'remove', connectionId: 'conn-2' },
    })
  })

  it('save quiescence waits for an earlier connection save that is still running', async () => {
    let releaseFirstSave: () => void = () => undefined
    applyLightningConnectionCommand
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            releaseFirstSave = () => resolve([])
          }),
      )
      .mockResolvedValueOnce([])

    const firstSave = orchestrateLightningSaveConnections({
      ...railScope,
      command: { kind: 'remove', connectionId: 'conn-1' },
    })
    await vi.waitFor(() => expect(applyLightningConnectionCommand).toHaveBeenCalledTimes(1))
    await orchestrateLightningSaveConnections({
      ...railScope,
      command: { kind: 'remove', connectionId: 'conn-2' },
    })

    let quiet = false
    const quiescence = awaitLightningSaveQuiescence().then(() => {
      quiet = true
    })
    for (let step = 0; step < 10; step += 1) {
      await Promise.resolve()
    }
    expect(quiet).toBe(false)

    releaseFirstSave()
    await firstSave
    await quiescence
    expect(quiet).toBe(true)
  })

  it('a successful connection save adopts the written list into the lightning store', async () => {
    const writtenConnections = [connectedWalletFixture('conn-1')]
    applyLightningConnectionCommand.mockResolvedValueOnce(writtenConnections)

    await orchestrateLightningSaveConnections({
      ...railScope,
      command: { kind: 'rename', connectionId: 'conn-1', label: 'Renamed' },
    })

    expect(replaceConnectionsForWallet).toHaveBeenCalledWith(
      railScope.walletId,
      writtenConnections,
    )
  })

  it('retrying a failed connection save adopts the written list', async () => {
    const writtenConnections = [connectedWalletFixture('conn-1')]
    applyLightningConnectionCommand
      .mockRejectedValueOnce(new Error('disk full'))
      .mockResolvedValueOnce(writtenConnections)
    await expect(
      orchestrateLightningSaveConnections({
        ...railScope,
        command: { kind: 'rename', connectionId: 'conn-1', label: 'Renamed' },
      }),
    ).rejects.toThrow('disk full')

    await orchestrateLightningRetrySave()

    expect(replaceConnectionsForWallet).toHaveBeenCalledWith(
      railScope.walletId,
      writtenConnections,
    )
  })

  it('save connections list success', async () => {
    await orchestrateLightningSaveConnections({
      ...railScope,
      command: { kind: 'remove', connectionId: 'conn-1' },
    })

    expect(getLightningSaveLifecycleSnapshot().savePhase).toBe('not-saving')
    expect(applyLightningConnectionCommand).toHaveBeenCalled()
  })

  it('save failure sets save-error', async () => {
    batchApplyNwcSnapshotPatches.mockRejectedValue(new Error('disk full'))

    await expect(
      orchestrateLightningSaveSnapshotPatches({
        ...railScope,
        patches: [{ connectionId: 'conn-1' }],
      }),
    ).rejects.toThrow('disk full')
    expect(getLightningSaveLifecycleSnapshot().savePhase).toBe('save-error')
  })

  it('orchestrateLightningRetrySave after save-error', async () => {
    batchApplyNwcSnapshotPatches.mockRejectedValueOnce(new Error('disk full'))
    await expect(
      orchestrateLightningSaveSnapshotPatches({
        ...railScope,
        patches: [{ connectionId: 'conn-1' }],
      }),
    ).rejects.toThrow()

    await orchestrateLightningRetrySave()
    expect(getLightningSaveLifecycleSnapshot().savePhase).toBe('not-saving')
  })

  it('acknowledgeLightningSaveErrorForForcedLock clears block', async () => {
    batchApplyNwcSnapshotPatches.mockRejectedValue(new Error('disk full'))
    await expect(
      orchestrateLightningSaveSnapshotPatches({
        ...railScope,
        patches: [{ connectionId: 'conn-1' }],
      }),
    ).rejects.toThrow()
    expect(isLightningSaveBlockingLock()).toBe(true)

    acknowledgeLightningSaveErrorForForcedLock()
    expect(isLightningSaveBlockingLock()).toBe(false)
  })

  it('isLightningSaveBlockingLock when save-error', async () => {
    batchApplyNwcSnapshotPatches.mockRejectedValue(new Error('disk full'))
    await expect(
      orchestrateLightningSaveSnapshotPatches({
        ...railScope,
        patches: [{ connectionId: 'conn-1' }],
      }),
    ).rejects.toThrow()
    expect(isLightningSaveBlockingLock()).toBe(true)
  })
})
