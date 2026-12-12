import { beforeEach, describe, expect, it, vi } from 'vitest'

const syncWallet = vi.fn()
const fullScanWallet = vi.fn()
const getBalance = vi.fn()
const getTransactionList = vi.fn()
const setBalance = vi.fn()
const setTransactions = vi.fn()
const settingsRows = vi.hoisted(() => new Map<string, string>())
const walletState = {
  activeWalletId: 1 as number | null,
  networkMode: 'regtest' as 'regtest' | 'mainnet',
}

vi.mock('sonner', () => ({
  toast: {
    loading: vi.fn(),
    success: vi.fn(),
    dismiss: vi.fn(),
  },
}))

vi.mock('@/stores/cryptoStore', () => ({
  useCryptoStore: {
    getState: () => ({
      syncWallet,
      fullScanWallet,
      getBalance,
      getTransactionList,
    }),
  },
}))

vi.mock('@/stores/walletStore', () => ({
  useWalletStore: {
    getState: () => ({
      activeWalletId: walletState.activeWalletId,
      networkMode: walletState.networkMode,
      setBalance,
      setTransactions,
    }),
  },
}))

vi.mock('@/db/database', () => ({
  ensureSchemaAndDataMigrated: vi.fn().mockResolvedValue(undefined),
  getDatabase: vi.fn(() => ({
    selectFrom: vi.fn(() => ({
      select: vi.fn(() => ({
        where: vi.fn((_column: string, _op: string, key: string) => ({
          executeTakeFirst: vi.fn(async () => {
            const value = settingsRows.get(key)
            if (value == null) return undefined
            return { value }
          }),
        })),
      })),
    })),
  })),
}))

import { toast } from 'sonner'
import {
  dismissAbandonedBlockchainScan,
  syncActiveWalletAndUpdateState,
} from '@/lib/wallet/wallet-utils'

const settledBalance = {
  confirmedSats: 100_000,
  trustedPendingSats: 0,
  untrustedPendingSats: 0,
  immatureSats: 0,
  totalSats: 100_000,
}

describe('syncActiveWalletAndUpdateState incremental follow-up', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    settingsRows.clear()
    getTransactionList.mockResolvedValue([])
    walletState.activeWalletId = 1
    walletState.networkMode = 'regtest'
    fullScanWallet.mockResolvedValue(undefined)
    vi.mocked(toast.loading).mockReturnValue('scan-toast' as unknown as string & number)
  })

  it('runs one follow-up sync when first pass leaves only untrusted pending', async () => {
    getBalance
      .mockResolvedValueOnce({
        confirmedSats: 0,
        trustedPendingSats: 0,
        untrustedPendingSats: 100_000,
        immatureSats: 0,
        totalSats: 100_000,
      })
      .mockResolvedValueOnce(settledBalance)
      .mockResolvedValueOnce(settledBalance)

    await syncActiveWalletAndUpdateState('regtest')

    expect(syncWallet).toHaveBeenCalledTimes(2)
    expect(setBalance).toHaveBeenCalledWith(settledBalance)
  })

  it('does not run follow-up sync when first pass already has confirmed balance', async () => {
    getBalance.mockResolvedValue(settledBalance)

    await syncActiveWalletAndUpdateState('regtest')

    expect(syncWallet).toHaveBeenCalledTimes(1)
  })

  it('does not toast Wallet synced when the active wallet changed during a full scan', async () => {
    fullScanWallet.mockImplementation(async () => {
      walletState.activeWalletId = 2
    })
    getBalance.mockResolvedValue(settledBalance)

    await syncActiveWalletAndUpdateState('regtest', { useFullScan: true, walletId: 1 })

    expect(toast.success).not.toHaveBeenCalled()
    expect(toast.dismiss).toHaveBeenCalledWith('scan-toast')
    expect(setBalance).not.toHaveBeenCalled()
  })

  it('an older full scan does not close the newer scan toast', async () => {
    let releaseOlderScan = () => {}
    let releaseNewerScan = () => {}
    fullScanWallet
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            releaseOlderScan = resolve
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            releaseNewerScan = resolve
          }),
      )
    getBalance.mockResolvedValue(settledBalance)

    const olderScan = syncActiveWalletAndUpdateState('regtest', { useFullScan: true, walletId: 1 })
    await vi.waitFor(() => expect(fullScanWallet).toHaveBeenCalledTimes(1))
    const newerScan = syncActiveWalletAndUpdateState('regtest', { useFullScan: true, walletId: 1 })
    await vi.waitFor(() => expect(fullScanWallet).toHaveBeenCalledTimes(2))

    walletState.activeWalletId = 2
    releaseOlderScan()
    await olderScan
    expect(toast.dismiss).not.toHaveBeenCalled()

    walletState.activeWalletId = 1
    releaseNewerScan()
    await newerScan
    expect(toast.success).toHaveBeenCalledWith('Wallet synced', { id: 'scan-toast' })
  })

  it('does not scan the fallback after the full scan was abandoned', async () => {
    walletState.networkMode = 'mainnet'
    settingsRows.set('esplora_fallback_enabled_mainnet', '1')
    fullScanWallet.mockImplementation(async () => {
      dismissAbandonedBlockchainScan()
      throw new Error('Worker was terminated')
    })

    await expect(
      syncActiveWalletAndUpdateState('mainnet', { useFullScan: true, walletId: 1 }),
    ).rejects.toThrow('On-chain scan cancelled')
    expect(fullScanWallet).toHaveBeenCalledTimes(1)
    expect(setBalance).not.toHaveBeenCalled()
  })

  it('retries a 429 from the fallback full scan once', async () => {
    vi.useFakeTimers()
    walletState.networkMode = 'mainnet'
    settingsRows.set('esplora_fallback_enabled_mainnet', '1')
    getBalance.mockResolvedValue(settledBalance)
    fullScanWallet
      .mockRejectedValueOnce(new Error('Esplora upstream timed out'))
      .mockRejectedValueOnce(new Error('HTTP status 429'))
      .mockResolvedValueOnce(undefined)

    const scanPromise = syncActiveWalletAndUpdateState('mainnet', {
      useFullScan: true,
      walletId: 1,
    })
    const settled = scanPromise.then(
      () => ({ ok: true as const }),
      (error: unknown) => ({ ok: false as const, error }),
    )
    try {
      await vi.runAllTimersAsync()
    } finally {
      vi.useRealTimers()
    }
    const result = await settled

    expect(result.ok).toBe(true)
    expect(fullScanWallet).toHaveBeenCalledTimes(3)
    const fallbackUrl = `${window.location.origin}/api/esplora/blockstream/mainnet`
    expect(fullScanWallet.mock.calls[0]?.[0]).toBe(
      `${window.location.origin}/api/esplora/default/mainnet`,
    )
    expect(fullScanWallet.mock.calls[1]?.[0]).toBe(fallbackUrl)
    expect(fullScanWallet.mock.calls[2]?.[0]).toBe(fallbackUrl)
    expect(setBalance).toHaveBeenCalledWith(settledBalance)
  })
})
