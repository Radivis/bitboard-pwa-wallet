import { describe, it, expect, vi, beforeEach } from 'vitest'
import { getWalletSecretsEncrypted } from '@/db/wallet-persistence'
import {
  MainnetBalanceProbeUnverifiableError,
  listWalletsWithPositiveMainnetOnChainBalance,
  sumMainnetOnChainSatsForWallet,
} from '@/lib/esplora/mainnet-onchain-balance-probe'

const mockSumFromEncryptedPayload = vi.fn()
const mockCancelQueries = vi.fn()
const mockAwaitInFlightWalletSecretsWrites = vi.fn()
const mockEnsureSecretsChannel = vi.fn()

let mockActiveWalletId: number | null = 1

const payloadCiphertext = {
  ciphertext: new Uint8Array([9]),
  iv: new Uint8Array([8]),
  salt: new Uint8Array([7]),
  kdfPhc: 'phc',
}

const mnemonicCiphertext = {
  ciphertext: new Uint8Array([1]),
  iv: new Uint8Array([2]),
  salt: new Uint8Array([3]),
  kdfPhc: 'phc',
}

const walletDatabase = { kind: 'wallet-db' }

vi.mock('@/db/database', () => ({
  getDatabase: () => walletDatabase,
}))

vi.mock('@/db/wallet-persistence', () => ({
  getWalletSecretsEncrypted: vi.fn(),
}))

vi.mock('@/db/wallet-secrets-write-tracker', () => ({
  awaitInFlightWalletSecretsWrites: () => mockAwaitInFlightWalletSecretsWrites(),
}))

vi.mock('@/lib/shared/app-query-client', () => ({
  appQueryClient: {
    cancelQueries: () => mockCancelQueries(),
  },
}))

vi.mock('@/workers/secrets-channel', () => ({
  ensureSecretsChannel: () => mockEnsureSecretsChannel(),
}))

vi.mock('@/stores/cryptoStore', () => ({
  useCryptoStore: {
    getState: () => ({
      sumMainnetOnChainBalanceFromEncryptedPayload: mockSumFromEncryptedPayload,
    }),
  },
}))

vi.mock('@/stores/walletStore', () => ({
  useWalletStore: {
    getState: () => ({
      activeWalletId: mockActiveWalletId,
    }),
  },
}))

describe('sumMainnetOnChainSatsForWallet', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockActiveWalletId = 1
    mockAwaitInFlightWalletSecretsWrites.mockResolvedValue(undefined)
    mockCancelQueries.mockResolvedValue(undefined)
    mockEnsureSecretsChannel.mockResolvedValue(undefined)
    vi.mocked(getWalletSecretsEncrypted).mockResolvedValue({
      payload: payloadCiphertext,
      mnemonic: mnemonicCiphertext,
    })
    mockSumFromEncryptedPayload.mockResolvedValue({
      totalSats: 50_000,
      unverifiable: false,
    })
  })

  it('sends the payload ciphertext to the worker', async () => {
    const total = await sumMainnetOnChainSatsForWallet({ walletId: 4 })

    expect(total).toBe(50_000)
    expect(getWalletSecretsEncrypted).toHaveBeenCalledWith(walletDatabase, 4)
    expect(mockSumFromEncryptedPayload).toHaveBeenCalledTimes(1)
    expect(mockSumFromEncryptedPayload).toHaveBeenCalledWith({
      encryptedPayload: payloadCiphertext,
    })
    const workerArgument = JSON.stringify(mockSumFromEncryptedPayload.mock.calls[0][0])
    expect(workerArgument).not.toContain('externalDescriptor')
    expect(workerArgument).not.toContain('changeSet')
  })

  it('cancels queries and waits for in-flight writes before the worker call', async () => {
    await sumMainnetOnChainSatsForWallet({ walletId: 1 })

    expect(mockCancelQueries).toHaveBeenCalledTimes(1)
    expect(mockAwaitInFlightWalletSecretsWrites).toHaveBeenCalledTimes(1)
    expect(mockEnsureSecretsChannel).toHaveBeenCalledTimes(1)
    expect(mockCancelQueries.mock.invocationCallOrder[0]).toBeLessThan(
      mockSumFromEncryptedPayload.mock.invocationCallOrder[0],
    )
    expect(mockAwaitInFlightWalletSecretsWrites.mock.invocationCallOrder[0]).toBeLessThan(
      mockSumFromEncryptedPayload.mock.invocationCallOrder[0],
    )
  })

  it('throws when no active wallet is loaded', async () => {
    mockActiveWalletId = null

    await expect(sumMainnetOnChainSatsForWallet({ walletId: 1 })).rejects.toThrow(
      'No active wallet loaded for mainnet balance probe',
    )
    expect(getWalletSecretsEncrypted).not.toHaveBeenCalled()
    expect(mockSumFromEncryptedPayload).not.toHaveBeenCalled()
  })

  it('throws MainnetBalanceProbeUnverifiableError when the worker reports unverifiable', async () => {
    mockSumFromEncryptedPayload.mockResolvedValue({
      totalSats: 12,
      unverifiable: true,
    })

    await expect(sumMainnetOnChainSatsForWallet({ walletId: 1 })).rejects.toBeInstanceOf(
      MainnetBalanceProbeUnverifiableError,
    )
  })

  it('returns the worker total when the balance is verifiable', async () => {
    mockSumFromEncryptedPayload.mockResolvedValue({
      totalSats: 0,
      unverifiable: false,
    })

    await expect(sumMainnetOnChainSatsForWallet({ walletId: 1 })).resolves.toBe(0)
  })
})

describe('listWalletsWithPositiveMainnetOnChainBalance', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockActiveWalletId = 1
    mockAwaitInFlightWalletSecretsWrites.mockResolvedValue(undefined)
    mockCancelQueries.mockResolvedValue(undefined)
    mockEnsureSecretsChannel.mockResolvedValue(undefined)
    vi.mocked(getWalletSecretsEncrypted).mockResolvedValue({
      payload: payloadCiphertext,
      mnemonic: mnemonicCiphertext,
    })
  })

  it('collects positive rows and unverifiable names without aborting', async () => {
    mockSumFromEncryptedPayload
      .mockResolvedValueOnce({ totalSats: 50_000, unverifiable: false })
      .mockResolvedValueOnce({ totalSats: 0, unverifiable: true })
      .mockResolvedValueOnce({ totalSats: 0, unverifiable: false })

    const summary = await listWalletsWithPositiveMainnetOnChainBalance({
      wallets: [
        { walletId: 1, name: 'Wallet One' },
        { walletId: 2, name: '  ' },
        { walletId: 3, name: 'Wallet Three' },
      ],
    })

    expect(summary.positiveBalanceRows).toEqual([
      { walletId: 1, name: 'Wallet One', totalSats: 50_000 },
    ])
    expect(summary.unverifiableWalletNames).toEqual(['Wallet 2'])
    expect(mockCancelQueries).toHaveBeenCalledTimes(1)
    expect(mockAwaitInFlightWalletSecretsWrites).toHaveBeenCalledTimes(1)
    expect(mockSumFromEncryptedPayload).toHaveBeenCalledTimes(3)
  })

  it('aborts the list when the worker throws', async () => {
    mockSumFromEncryptedPayload
      .mockResolvedValueOnce({ totalSats: 10, unverifiable: false })
      .mockRejectedValueOnce(new Error('Secrets port not set'))

    await expect(
      listWalletsWithPositiveMainnetOnChainBalance({
        wallets: [
          { walletId: 1, name: 'Wallet One' },
          { walletId: 2, name: 'Wallet Two' },
        ],
      }),
    ).rejects.toThrow('Secrets port not set')
  })
})
