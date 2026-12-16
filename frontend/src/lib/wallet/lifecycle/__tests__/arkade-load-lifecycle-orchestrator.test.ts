import { beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from 'sonner'

const featureState = vi.hoisted(() => ({
  isArkadeEnabled: true,
  isMainnetAccessEnabled: false,
}))

const TEST_ACCOUNT_ID = 'conn-load-test'

const workerMocks = vi.hoisted(() => ({
  openSession: vi.fn(),
  hasOpenSession: vi.fn(),
  closeSession: vi.fn(),
  reconcileActiveAccountId: vi.fn(),
  finalizePendingTransactions: vi.fn(),
  delegateSpendableVtxos: vi.fn(),
  syncBumperWallet: vi.fn(),
  getUnilateralExitFrontendPersistence: vi.fn(async () => ({
    job: {
      selectedLeafOutpoints: [],
      currentStepRelayedSinceUnix: null,
      jobStartedAtUnix: null,
    },
    automationPrefs: {
      enabled: false,
      feePresetLabel: 'Medium',
      maxFeeRateSatPerVb: 10,
    },
    lastFailure: null,
  })),
  setUnilateralExitFrontendPersistence: vi.fn(async () => {}),
  setUnilateralExitJob: vi.fn(async () => {}),
  setUnilateralExitAutomationPrefs: vi.fn(async () => {}),
  setUnilateralExitFailure: vi.fn(async () => {}),
}))

const walletState = vi.hoisted(() => ({
  activeWalletId: 1 as number | null,
}))
const setActiveArkadeAccountIdMock = vi.hoisted(() => vi.fn())
const setLastOperatorSyncTimeMock = vi.hoisted(() => vi.fn())
const setArkadeSignerMigrationHintMock = vi.hoisted(() => vi.fn())
const refreshArkadeStoreFromLoadedWasmMock = vi.hoisted(() => vi.fn())
const publishArkadeDashboardFromOpenSessionMock = vi.hoisted(() => vi.fn())
const findActiveArkadeAccountSummaryMock = vi.hoisted(() => vi.fn())
const ensureArkadeAccountMock = vi.hoisted(() => vi.fn())
const orchestrateArkadePostLoadSyncMock = vi.hoisted(() => vi.fn())
const closeArkadeSessionMock = vi.hoisted(() => vi.fn())
const getArkadeWorkerIfExistsMock = vi.hoisted(() => vi.fn())
const terminateArkadeWorkerMock = vi.hoisted(() => vi.fn())
const clearArkadeDashboardStoreMock = vi.hoisted(() => vi.fn())

vi.mock('sonner', () => ({
  toast: { error: vi.fn() },
}))

vi.mock('@/stores/featureStore', () => ({
  useFeatureStore: {
    getState: () => featureState,
  },
}))

vi.mock('@/stores/walletStore', () => ({
  useWalletStore: {
    getState: () => ({
      activeWalletId: walletState.activeWalletId,
      setActiveArkadeAccountId: setActiveArkadeAccountIdMock,
      setLastOperatorSyncTime: setLastOperatorSyncTimeMock,
      setArkadeSignerMigrationHint: setArkadeSignerMigrationHintMock,
    }),
  },
}))

vi.mock('@/workers/arkade-factory', () => ({
  getArkadeWorker: () => workerMocks,
  getArkadeWorkerIfExists: (...args: unknown[]) => getArkadeWorkerIfExistsMock(...args),
  terminateArkadeWorker: (...args: unknown[]) => terminateArkadeWorkerMock(...args),
}))

vi.mock('@/db/database', () => ({
  getDatabase: vi.fn(() => ({})),
}))

vi.mock('@/db/wallet-persistence', () => ({
  getWalletSecretsEncrypted: vi.fn(async () => ({
    mnemonic: { ciphertext: new Uint8Array(), iv: new Uint8Array(), salt: new Uint8Array(), kdfPhc: 'x' },
    payload: { ciphertext: new Uint8Array(), iv: new Uint8Array(), salt: new Uint8Array(), kdfPhc: 'x' },
  })),
}))

vi.mock('@/lib/wallet/resolve-bumper-hydrate', () => ({
  resolveBumperHydrateForSessionOpen: vi.fn(async () => ({
    bumperChangesetJson: undefined,
    bumperFullScanDone: false,
  })),
}))

vi.mock('@/db/storage-adapter', () => ({
  sqliteStorage: {
    getItem: vi.fn(async () => null),
    setItem: vi.fn(async () => {}),
    removeItem: vi.fn(async () => {}),
  },
}))

vi.mock('@/workers/secrets-channel', () => ({
  ensureSecretsChannel: vi.fn().mockResolvedValue(undefined),
  ensureArkadeWorkerSecretsChannel: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/workers/arkade-persistence-channel', () => ({
  ensureArkadeEncryptedSecretsHost: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/lib/arkade/arkade-accounts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/arkade/arkade-accounts')>()
  return {
    ...actual,
    findActiveArkadeAccountSummary: (...args: unknown[]) =>
      findActiveArkadeAccountSummaryMock(...args),
    ensureArkadeAccount: (...args: unknown[]) =>
      ensureArkadeAccountMock(...args),
  }
})

vi.mock('@/lib/arkade/arkade-persistence-store-sync', () => ({
  refreshArkadeStoreFromLoadedWasm: (...args: unknown[]) =>
    refreshArkadeStoreFromLoadedWasmMock(...args),
  publishArkadeDashboardFromOpenSession: (...args: unknown[]) =>
    publishArkadeDashboardFromOpenSessionMock(...args),
  clearArkadeDashboardStore: (...args: unknown[]) =>
    clearArkadeDashboardStoreMock(...args),
}))

vi.mock('@/lib/wallet/lifecycle/arkade-sync-lifecycle-orchestrator', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@/lib/wallet/lifecycle/arkade-sync-lifecycle-orchestrator')
  >()
  return {
    ...actual,
    orchestrateArkadePostLoadSync: (...args: unknown[]) =>
      orchestrateArkadePostLoadSyncMock(...args),
    configureArkadeSyncForLoadedRail: actual.configureArkadeSyncForLoadedRail,
  }
})

vi.mock('@/lib/arkade/arkade-session-service', () => ({
  closeArkadeSession: (...args: unknown[]) => closeArkadeSessionMock(...args),
}))

import {
  getArkadeLoadLifecycleSnapshot,
  isArkadeLoadFailedForNetwork,
  orchestrateArkadeLoad,
  resetArkadeLoadLifecycleStateForTests,
} from '@/lib/wallet/lifecycle/arkade-load-lifecycle-orchestrator'
import { SESSION_START_TIMEOUT_MS } from '@/lib/wallet/lifecycle/session-start-timeout'

describe('arkade-load-lifecycle-orchestrator', () => {
  beforeEach(() => {
    resetArkadeLoadLifecycleStateForTests()
    vi.clearAllMocks()
    featureState.isArkadeEnabled = true
    walletState.activeWalletId = 1
    workerMocks.openSession.mockResolvedValue({
      arkadeAddress: 'tark1qtest',
      operatorSignerPkHex: '02deadbeef',
    })
    workerMocks.hasOpenSession.mockResolvedValue(false)
    workerMocks.closeSession.mockResolvedValue(undefined)
    workerMocks.reconcileActiveAccountId.mockResolvedValue(undefined)
    workerMocks.finalizePendingTransactions.mockResolvedValue({ finalized: 0, pending: 0 })
    workerMocks.delegateSpendableVtxos.mockResolvedValue({ delegated: 0, failed: 0 })
    workerMocks.syncBumperWallet.mockResolvedValue(undefined)
    getArkadeWorkerIfExistsMock.mockReturnValue(null)
    findActiveArkadeAccountSummaryMock.mockResolvedValue(undefined)
    ensureArkadeAccountMock.mockResolvedValue({
      id: TEST_ACCOUNT_ID,
      label: 'signet',
      networkMode: 'mutinynet',
      operatorUrl: 'https://asp.example',
      operatorSignerPkHex: '02deadbeef',
      createdAt: '2020-01-01T00:00:00.000Z',
    })
    refreshArkadeStoreFromLoadedWasmMock.mockResolvedValue(undefined)
    publishArkadeDashboardFromOpenSessionMock.mockResolvedValue(undefined)
    orchestrateArkadePostLoadSyncMock.mockResolvedValue(undefined)
    closeArkadeSessionMock.mockResolvedValue(undefined)
  })

  it('load not-configured when feature off', async () => {
    featureState.isArkadeEnabled = false

    await orchestrateArkadeLoad({ walletId: 1, networkMode: 'mutinynet' })

    expect(getArkadeLoadLifecycleSnapshot().loadPhase).toBe('not-configured')
    expect(closeArkadeSessionMock).toHaveBeenCalled()
    expect(workerMocks.openSession).not.toHaveBeenCalled()
  })

  it('shows the unfinished payment error and still finishes session open', async () => {
    workerMocks.finalizePendingTransactions.mockResolvedValue({
      finalized: 0,
      pending: 0,
      unmatchedPendingSats: 50_000,
      unmatchedPendingCount: 1,
      unmatchedPendingArkTxids: ['ab'.repeat(32)],
    })

    await orchestrateArkadeLoad({ walletId: 1, networkMode: 'mutinynet' })

    expect(getArkadeLoadLifecycleSnapshot().loadPhase).toBe('loaded')
    expect(toast.error).toHaveBeenCalledWith(
      `50,000 sats are in an unfinished payment. This wallet did not complete it, and that amount cannot be spent until the operator clears it. It spends a coin this wallet could not find. Ark transaction: ${'ab'.repeat(32)}.`,
    )
  })

  it('load success publishes the envelope without a live refresh in the load body', async () => {
    const callOrder: string[] = []
    publishArkadeDashboardFromOpenSessionMock.mockImplementation(async () => {
      callOrder.push('publish')
    })
    setActiveArkadeAccountIdMock.mockImplementation(() => {
      callOrder.push('setActive')
    })

    await orchestrateArkadeLoad({ walletId: 1, networkMode: 'mutinynet' })

    expect(getArkadeLoadLifecycleSnapshot().loadPhase).toBe('loaded')
    expect(workerMocks.openSession).toHaveBeenCalled()
    expect(callOrder).toEqual(['publish', 'setActive'])
    expect(refreshArkadeStoreFromLoadedWasmMock).not.toHaveBeenCalled()
    expect(orchestrateArkadePostLoadSyncMock).toHaveBeenCalledWith(
      expect.objectContaining({
        walletId: 1,
        networkMode: 'mutinynet',
        arkadeAccountId: TEST_ACCOUNT_ID,
      }),
    )
  })

  it('setActiveArkadeAccountId at loaded before post-load sync', async () => {
    const order: string[] = []
    setActiveArkadeAccountIdMock.mockImplementation(() => order.push('setActive'))
    orchestrateArkadePostLoadSyncMock.mockImplementation(async () => {
      order.push('postLoadSync')
    })

    await orchestrateArkadeLoad({ walletId: 1, networkMode: 'mutinynet' })

    expect(order.indexOf('setActive')).toBeLessThan(order.indexOf('postLoadSync'))
  })

  it('LIFE-ARK-LOAD-04 reaches loaded without starting bumper Esplora', async () => {
    await orchestrateArkadeLoad({ walletId: 1, networkMode: 'mutinynet' })

    expect(getArkadeLoadLifecycleSnapshot().loadPhase).toBe('loaded')
    expect(workerMocks.syncBumperWallet).not.toHaveBeenCalled()
    expect(publishArkadeDashboardFromOpenSessionMock).toHaveBeenCalled()
    expect(refreshArkadeStoreFromLoadedWasmMock).not.toHaveBeenCalled()
  })

  it('LIFE-ARK-LOAD-07 a live refresh that never returns does not fail session start', async () => {
    vi.useFakeTimers()
    refreshArkadeStoreFromLoadedWasmMock.mockImplementation(() => new Promise(() => {}))
    try {
      const loadPromise = orchestrateArkadeLoad({ walletId: 1, networkMode: 'mutinynet' })
      await vi.advanceTimersByTimeAsync(SESSION_START_TIMEOUT_MS)
      await loadPromise

      expect(getArkadeLoadLifecycleSnapshot().loadPhase).toBe('loaded')
      expect(terminateArkadeWorkerMock).not.toHaveBeenCalled()
      expect(publishArkadeDashboardFromOpenSessionMock).toHaveBeenCalled()
    } finally {
      resetArkadeLoadLifecycleStateForTests()
      vi.useRealTimers()
    }
  })

  it('does not mark the rail loaded when the active wallet changed', async () => {
    walletState.activeWalletId = 2

    await orchestrateArkadeLoad({ walletId: 1, networkMode: 'mutinynet' })

    expect(getArkadeLoadLifecycleSnapshot().loadPhase).toBe('not-configured')
    expect(workerMocks.openSession).not.toHaveBeenCalled()
    expect(publishArkadeDashboardFromOpenSessionMock).not.toHaveBeenCalled()
    expect(refreshArkadeStoreFromLoadedWasmMock).not.toHaveBeenCalled()
  })

  it('opens the new wallet session when the previous Arkade load fails in flight', async () => {
    let rejectPreviousOpen: (error: Error) => void = () => {}
    let markPreviousOpenStarted: () => void = () => {}
    const previousOpenStarted = new Promise<void>((resolve) => {
      markPreviousOpenStarted = resolve
    })

    workerMocks.openSession.mockImplementation(async (params: { walletId: number }) => {
      if (params.walletId === 1) {
        markPreviousOpenStarted()
        await new Promise<never>((_resolve, reject) => {
          rejectPreviousOpen = reject
        })
      }
      return {
        arkadeAddress: 'tark1qnew',
        operatorSignerPkHex: '02deadbeef',
      }
    })

    const previousLoad = orchestrateArkadeLoad({ walletId: 1, networkMode: 'mutinynet' })
    await previousOpenStarted

    walletState.activeWalletId = 2
    const nextLoad = orchestrateArkadeLoad({ walletId: 2, networkMode: 'mutinynet' })
    rejectPreviousOpen(new Error('operator unreachable'))

    await expect(previousLoad).rejects.toThrow('operator unreachable')
    await nextLoad

    expect(workerMocks.openSession).toHaveBeenCalledWith(
      expect.objectContaining({ walletId: 2 }),
    )
    expect(getArkadeLoadLifecycleSnapshot().loadPhase).toBe('loaded')
    expect(clearArkadeDashboardStoreMock).not.toHaveBeenCalled()
    expect(terminateArkadeWorkerMock).toHaveBeenCalled()
  })

  it('fails session start after 30 seconds and keeps that error if open finishes later', async () => {
    vi.useFakeTimers()
    let resolveOpen: (value: { arkadeAddress: string; operatorSignerPkHex: string }) => void =
      () => {}
    workerMocks.openSession.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveOpen = resolve
        }),
    )

    try {
      const loadPromise = orchestrateArkadeLoad({ walletId: 1, networkMode: 'mutinynet' })
      const failure = expect(loadPromise).rejects.toThrow('Arkade session start timed out')

      await vi.advanceTimersByTimeAsync(SESSION_START_TIMEOUT_MS - 1)
      expect(getArkadeLoadLifecycleSnapshot().loadPhase).toBe('loading')

      await vi.advanceTimersByTimeAsync(1)
      await failure

      expect(getArkadeLoadLifecycleSnapshot()).toEqual({
        loadPhase: 'load-error',
        networkMode: 'mutinynet',
        errorMessage: 'Arkade session start timed out',
      })
      expect(terminateArkadeWorkerMock).toHaveBeenCalled()

      resolveOpen({ arkadeAddress: 'tark1qtest', operatorSignerPkHex: '02deadbeef' })
      await vi.advanceTimersByTimeAsync(0)

      expect(getArkadeLoadLifecycleSnapshot().loadPhase).toBe('load-error')
      expect(setActiveArkadeAccountIdMock).not.toHaveBeenCalled()
    } finally {
      resetArkadeLoadLifecycleStateForTests()
      vi.useRealTimers()
    }
  })

  it('load failure sets load-error and tears down worker without leaving loading', async () => {
    getArkadeWorkerIfExistsMock.mockReturnValue(workerMocks)
    workerMocks.openSession.mockRejectedValueOnce(
      new Error('sdkPersistenceJson operator signer mismatch'),
    )

    await expect(
      orchestrateArkadeLoad({ walletId: 1, networkMode: 'mutinynet' }),
    ).rejects.toThrow('sdkPersistenceJson operator signer mismatch')

    expect(getArkadeLoadLifecycleSnapshot()).toEqual({
      loadPhase: 'load-error',
      networkMode: 'mutinynet',
      errorMessage: 'sdkPersistenceJson operator signer mismatch',
    })
    expect(workerMocks.closeSession).not.toHaveBeenCalled()
    expect(terminateArkadeWorkerMock).toHaveBeenCalled()
    expect(clearArkadeDashboardStoreMock).toHaveBeenCalled()
    expect(isArkadeLoadFailedForNetwork('mutinynet')).toBe(true)
    expect(isArkadeLoadFailedForNetwork('testnet')).toBe(false)
  })
})
