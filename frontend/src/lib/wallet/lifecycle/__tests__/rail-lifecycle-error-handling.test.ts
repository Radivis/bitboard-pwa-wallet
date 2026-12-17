import { beforeEach, describe, expect, it, vi } from 'vitest'

const featureState = vi.hoisted(() => ({
  isArkadeEnabled: true,
  isMainnetAccessEnabled: false,
}))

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

const findActiveArkadeAccountSummaryMock = vi.hoisted(() => vi.fn())
const ensureArkadeAccountMock = vi.hoisted(() => vi.fn())
const orchestrateArkadePostLoadSyncMock = vi.hoisted(() => vi.fn())
const saveLastSuccessfulOperatorSyncAtEncrypted = vi.hoisted(() => vi.fn())

vi.mock('@/stores/featureStore', () => ({
  useFeatureStore: {
    getState: () => featureState,
  },
}))

vi.mock('@/stores/walletStore', () => ({
  useWalletStore: {
    getState: () => ({
      activeWalletId: 1,
      setActiveArkadeAccountId: vi.fn(),
      setLastOperatorSyncTime: vi.fn(),
      setArkadeSignerMigrationHint: vi.fn(),
    }),
  },
}))

vi.mock('@/workers/arkade-factory', () => ({
  getArkadeWorker: () => workerMocks,
  getArkadeWorkerIfExists: vi.fn(() => null),
  terminateArkadeWorker: vi.fn(),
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
  refreshArkadeStoreFromLoadedWasm: vi.fn().mockResolvedValue(undefined),
  publishArkadeDashboardFromOpenSession: vi.fn().mockResolvedValue(undefined),
  clearArkadeDashboardStore: vi.fn(),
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
  closeArkadeSession: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/lib/arkade/arkade-encrypted-persistence-manager', () => ({
  saveLastSuccessfulOperatorSyncAtEncrypted: (...args: unknown[]) =>
    saveLastSuccessfulOperatorSyncAtEncrypted(...args),
}))

vi.mock('@/lib/arkade/arkade-dashboard-sync', () => ({
  invalidateArkadeDashboardQueries: vi.fn(),
}))

import {
  awaitArkadeLoadQuiescence,
  getArkadeLoadLifecycleSnapshot,
  orchestrateArkadeLoad,
  resetArkadeLoadLifecycleStateForTests,
} from '@/lib/wallet/lifecycle/arkade-load-lifecycle-orchestrator'
import {
  awaitArkadeSaveQuiescence,
  getArkadeSaveLifecycleSnapshot,
  isArkadeSaveBlockingLock,
  orchestrateArkadeSave,
  resetArkadeSaveLifecycleStateForTests,
} from '@/lib/wallet/lifecycle/arkade-save-lifecycle-orchestrator'

const TEST_ACCOUNT_ID = 'conn-error-test'

describe('rail-lifecycle-error-handling', () => {
  beforeEach(() => {
    resetArkadeLoadLifecycleStateForTests()
    resetArkadeSaveLifecycleStateForTests()
    vi.clearAllMocks()
    featureState.isArkadeEnabled = true
    workerMocks.openSession.mockResolvedValue({
      arkadeAddress: 'tark1qtest',
      operatorSignerPkHex: '02deadbeef',
    })
    workerMocks.hasOpenSession.mockResolvedValue(false)
    workerMocks.closeSession.mockResolvedValue(undefined)
    workerMocks.finalizePendingTransactions.mockResolvedValue({ finalized: 0, pending: 0 })
    workerMocks.delegateSpendableVtxos.mockResolvedValue({ delegated: 0, failed: 0 })
    workerMocks.syncBumperWallet.mockResolvedValue(undefined)
    findActiveArkadeAccountSummaryMock.mockResolvedValue(undefined)
    ensureArkadeAccountMock.mockResolvedValue({
      id: TEST_ACCOUNT_ID,
      label: 'signet',
      networkMode: 'mutinynet',
      operatorUrl: 'https://asp.example',
      operatorSignerPkHex: '02deadbeef',
      createdAt: '2020-01-01T00:00:00.000Z',
    })
    orchestrateArkadePostLoadSyncMock.mockResolvedValue(undefined)
    saveLastSuccessfulOperatorSyncAtEncrypted.mockResolvedValue(undefined)
  })

  it('prior arkade load failure stays on that load when a different wallet waits', async () => {
    let rejectFirstLoad!: (error: Error) => void
    workerMocks.openSession.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectFirstLoad = reject
        }),
    )

    const firstLoad = orchestrateArkadeLoad({ walletId: 1, networkMode: 'mutinynet' })
    await vi.waitFor(() =>
      expect(getArkadeLoadLifecycleSnapshot().loadPhase).toBe('loading'),
    )

    const secondLoad = orchestrateArkadeLoad({ walletId: 2, networkMode: 'mutinynet' })

    rejectFirstLoad(new Error('first load failed'))
    await expect(firstLoad).rejects.toThrow('first load failed')
    await expect(secondLoad).resolves.toBeUndefined()

    expect(getArkadeLoadLifecycleSnapshot()).toEqual({
      loadPhase: 'load-error',
      networkMode: 'mutinynet',
      errorMessage: 'first load failed',
    })
    expect(workerMocks.openSession).toHaveBeenCalledTimes(1)
  })

  it('awaitArkadeSaveQuiescence while save is failing propagates error', async () => {
    let rejectSave!: (error: Error) => void
    saveLastSuccessfulOperatorSyncAtEncrypted.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectSave = reject
        }),
    )

    const savePromise = orchestrateArkadeSave({
      walletId: 1,
      networkMode: 'mutinynet',
      arkadeAccountId: TEST_ACCOUNT_ID,
    })
    await vi.waitFor(() =>
      expect(getArkadeSaveLifecycleSnapshot().savePhase).toBe('saving'),
    )

    const quiescencePromise = awaitArkadeSaveQuiescence()
    rejectSave(new Error('disk full'))

    await expect(savePromise).rejects.toThrow('disk full')
    await expect(quiescencePromise).rejects.toThrow('disk full')
    expect(isArkadeSaveBlockingLock()).toBe(true)
  })

  it('load-error snapshot includes sanitized errorMessage', async () => {
    workerMocks.openSession.mockRejectedValueOnce(
      new Error('https://secret-host.example failed'),
    )

    await expect(
      orchestrateArkadeLoad({ walletId: 1, networkMode: 'mutinynet' }),
    ).rejects.toThrow()

    expect(getArkadeLoadLifecycleSnapshot().errorMessage).toBe('[url] failed')
  })

  it('awaitArkadeLoadQuiescence while load is failing propagates error', async () => {
    let rejectLoad!: (error: Error) => void
    workerMocks.openSession.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectLoad = reject
        }),
    )

    const loadPromise = orchestrateArkadeLoad({ walletId: 1, networkMode: 'mutinynet' })
    await vi.waitFor(() =>
      expect(getArkadeLoadLifecycleSnapshot().loadPhase).toBe('loading'),
    )

    const quiescencePromise = awaitArkadeLoadQuiescence()
    rejectLoad(new Error('session open failed'))

    await expect(loadPromise).rejects.toThrow('session open failed')
    await expect(quiescencePromise).rejects.toThrow('session open failed')
  })
})
