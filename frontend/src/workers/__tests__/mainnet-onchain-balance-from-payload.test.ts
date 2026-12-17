import { describe, expect, it, vi } from 'vitest'
import type { EncryptedBlob } from '@/lib/shared/encrypted-blob-types'
import type { BalanceInfo } from '@/workers/crypto-types'
import {
  sumMainnetOnChainBalanceFromEncryptedPayload,
  type SumMainnetOnChainBalanceDeps,
} from '@/workers/mainnet-onchain-balance-from-payload'

const NWC_SECRET = 'nostr+walletconnect://probe-secret'

const payloadBlob: EncryptedBlob = {
  ciphertext: new Uint8Array([1]),
  iv: new Uint8Array([2]),
  salt: new Uint8Array([3]),
  kdfPhc: 'phc',
}

function balance(totalSats: number): BalanceInfo {
  return {
    confirmedSats: totalSats,
    trustedPendingSats: 0,
    untrustedPendingSats: 0,
    immatureSats: 0,
    totalSats,
  }
}

function descriptorRow(params: {
  network: 'bitcoin' | 'signet' | 'testnet'
  externalDescriptor: string
  changeSet: string
}) {
  return {
    network: params.network,
    addressType: 'taproot' as const,
    accountId: 0,
    externalDescriptor: params.externalDescriptor,
    internalDescriptor: `${params.externalDescriptor}-int`,
    changeSet: params.changeSet,
    fullScanDone: false,
  }
}

function payloadPlaintext(
  descriptorWallets: ReturnType<typeof descriptorRow>[],
): string {
  return JSON.stringify({
    descriptorWallets,
    lightningNwcConnections: [
      {
        id: 'nwc-1',
        label: 'hidden',
        networkMode: 'mainnet',
        connectionString: NWC_SECRET,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    arkadeAccounts: [],
    barkAccounts: [],
  })
}

function sessionWithBalance(totalSats: number) {
  return {
    getBalance: vi.fn().mockResolvedValue(balance(totalSats)),
    free: vi.fn(),
  }
}

describe('sumMainnetOnChainBalanceFromEncryptedPayload', () => {
  it('sums every bitcoin row and skips other networks', async () => {
    const firstMainnetSession = sessionWithBalance(20_000)
    const secondMainnetSession = sessionWithBalance(30_000)
    const openSession = vi.fn(
      async (params: { externalDescriptor: string; network: string; useEmptyChain: boolean }) => {
        expect(params.network).toBe('bitcoin')
        expect(params.useEmptyChain).toBe(false)
        if (params.externalDescriptor === 'tr(mainnet-a)') return firstMainnetSession
        if (params.externalDescriptor === 'tr(mainnet-b)') return secondMainnetSession
        throw new Error(`opened unexpected descriptor ${params.externalDescriptor}`)
      },
    )
    const decrypt = vi.fn().mockResolvedValue(
      payloadPlaintext([
        descriptorRow({
          network: 'signet',
          externalDescriptor: 'tr(signet)',
          changeSet: '{"chain":"signet"}',
        }),
        descriptorRow({
          network: 'bitcoin',
          externalDescriptor: 'tr(mainnet-a)',
          changeSet: '{"chain":"a"}',
        }),
        descriptorRow({
          network: 'testnet',
          externalDescriptor: 'tr(testnet)',
          changeSet: '{"chain":"testnet"}',
        }),
        descriptorRow({
          network: 'bitcoin',
          externalDescriptor: 'tr(mainnet-b)',
          changeSet: '{"chain":"b"}',
        }),
      ]),
    )

    const probeResult = await sumMainnetOnChainBalanceFromEncryptedPayload(
      { decrypt, openSession },
      payloadBlob,
    )

    expect(probeResult).toEqual({ totalSats: 50_000, unverifiable: false })
    expect(JSON.stringify(probeResult)).not.toContain(NWC_SECRET)
    expect(openSession).toHaveBeenCalledTimes(2)
    expect(openSession).toHaveBeenCalledWith(
      expect.objectContaining({
        externalDescriptor: 'tr(mainnet-a)',
        internalDescriptor: 'tr(mainnet-a)-int',
        changesetJson: '{"chain":"a"}',
        useEmptyChain: false,
      }),
    )
    expect(firstMainnetSession.free).toHaveBeenCalledTimes(1)
    expect(secondMainnetSession.free).toHaveBeenCalledTimes(1)
  })

  it('returns 0 and opens nothing when there is no bitcoin row', async () => {
    const openSession = vi.fn()
    const decrypt = vi.fn().mockResolvedValue(
      payloadPlaintext([
        descriptorRow({
          network: 'signet',
          externalDescriptor: 'tr(signet)',
          changeSet: '{}',
        }),
      ]),
    )

    const probeResult = await sumMainnetOnChainBalanceFromEncryptedPayload(
      { decrypt, openSession },
      payloadBlob,
    )

    expect(probeResult).toEqual({ totalSats: 0, unverifiable: false })
    expect(openSession).not.toHaveBeenCalled()
  })

  it('frees every session, including when a later row is unverifiable', async () => {
    const firstSession = sessionWithBalance(40_000)
    const fallbackSession = sessionWithBalance(999_999)
    const openSession = vi
      .fn()
      .mockResolvedValueOnce(firstSession)
      .mockRejectedValueOnce(new Error('Wallet error: Network mismatch'))
      .mockResolvedValueOnce(fallbackSession)
    const decrypt = vi.fn().mockResolvedValue(
      payloadPlaintext([
        descriptorRow({
          network: 'bitcoin',
          externalDescriptor: 'tr(mainnet-a)',
          changeSet: '{"chain":"a"}',
        }),
        descriptorRow({
          network: 'bitcoin',
          externalDescriptor: 'tr(mainnet-b)',
          changeSet: '{"chain":"b"}',
        }),
      ]),
    )

    const probeResult = await sumMainnetOnChainBalanceFromEncryptedPayload(
      { decrypt, openSession },
      payloadBlob,
    )

    expect(probeResult).toEqual({ totalSats: 0, unverifiable: true })
    expect(firstSession.getBalance).toHaveBeenCalledTimes(1)
    expect(fallbackSession.getBalance).not.toHaveBeenCalled()
    expect(firstSession.free).toHaveBeenCalledTimes(1)
    expect(fallbackSession.free).toHaveBeenCalledTimes(1)
  })

  it('empty-chain fallback returns unverifiable and does not add that balance', async () => {
    const fallbackSession = sessionWithBalance(0)
    const openSession = vi
      .fn()
      .mockRejectedValueOnce(new Error('Wallet error: Genesis hash mismatch'))
      .mockResolvedValueOnce(fallbackSession)
    const decrypt = vi.fn().mockResolvedValue(
      payloadPlaintext([
        descriptorRow({
          network: 'bitcoin',
          externalDescriptor: 'tr(mainnet)',
          changeSet: '{"chain":"stale"}',
        }),
      ]),
    )

    const probeResult = await sumMainnetOnChainBalanceFromEncryptedPayload(
      { decrypt, openSession },
      payloadBlob,
    )

    expect(probeResult).toEqual({ totalSats: 0, unverifiable: true })
    expect(openSession).toHaveBeenCalledTimes(2)
    expect(openSession.mock.calls[1][0]).toMatchObject({ useEmptyChain: true })
    expect(fallbackSession.getBalance).not.toHaveBeenCalled()
    expect(fallbackSession.free).toHaveBeenCalledTimes(1)
  })

  it('descriptor mismatch returns unverifiable and does not add that balance', async () => {
    const fallbackSession = sessionWithBalance(0)
    const openSession = vi
      .fn()
      .mockRejectedValueOnce(
        new Error(
          "Wallet error: Descriptor mismatch for External keychain: loaded tr([aaa/86'/0'/0']xpub/0/*), expected tr([bbb/86'/0'/0']xpub/0/*)",
        ),
      )
      .mockResolvedValueOnce(fallbackSession)
    const decrypt = vi.fn().mockResolvedValue(
      payloadPlaintext([
        descriptorRow({
          network: 'bitcoin',
          externalDescriptor: 'tr(mainnet)',
          changeSet: '{"chain":"other-wallet"}',
        }),
      ]),
    )

    const probeResult = await sumMainnetOnChainBalanceFromEncryptedPayload(
      { decrypt, openSession },
      payloadBlob,
    )

    expect(probeResult).toEqual({ totalSats: 0, unverifiable: true })
    expect(fallbackSession.getBalance).not.toHaveBeenCalled()
    expect(fallbackSession.free).toHaveBeenCalledTimes(1)
  })

  it('a non-mismatch session error rejects', async () => {
    const openSession = vi.fn().mockRejectedValue(new Error('database locked'))
    const decrypt = vi.fn().mockResolvedValue(
      payloadPlaintext([
        descriptorRow({
          network: 'bitcoin',
          externalDescriptor: 'tr(mainnet)',
          changeSet: '{}',
        }),
      ]),
    )

    await expect(
      sumMainnetOnChainBalanceFromEncryptedPayload({ decrypt, openSession }, payloadBlob),
    ).rejects.toThrow('database locked')
    expect(openSession).toHaveBeenCalledTimes(1)
  })

  it('decrypts once and does not encrypt', async () => {
    const openSession = vi.fn().mockResolvedValue(sessionWithBalance(1))
    const decrypt = vi.fn().mockResolvedValue(
      payloadPlaintext([
        descriptorRow({
          network: 'bitcoin',
          externalDescriptor: 'tr(mainnet)',
          changeSet: '{}',
        }),
      ]),
    )
    const encrypt = vi.fn()
    const deps = { decrypt, openSession, encrypt } as SumMainnetOnChainBalanceDeps

    await sumMainnetOnChainBalanceFromEncryptedPayload(deps, payloadBlob)

    expect(decrypt).toHaveBeenCalledTimes(1)
    expect(decrypt).toHaveBeenCalledWith(payloadBlob)
    expect(encrypt).not.toHaveBeenCalled()
  })
})
