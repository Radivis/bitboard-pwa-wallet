import { describe, it, expect, afterEach, vi } from 'vitest'
import type { TransactionDetails } from '@/workers/crypto-types'
import {
  fetchEsploraChainTip,
  fetchEsploraTipBlockHeight,
  formatSats,
  getEsploraUrl,
  getTxGrossWalletDebitSats,
  getTxListDisplayAmountSats,
  onchainConfirmationCount,
  msatsAmountNumberFromSatsExact,
  MAX_SATS_MSAT_AMOUNT_NUMBER,
  MSATS_PER_SAT,
  parseBTC,
  validateEsploraUrl,
} from '../bitcoin-utils'

function txFixture(
  overrides: Partial<TransactionDetails>,
): TransactionDetails {
  return {
    txid: 'abc',
    sentSats: 0,
    receivedSats: 0,
    feeSats: null,
    confirmationBlockHeight: null,
    confirmationTime: null,
    isConfirmed: false,
    isLabTx: false,
    ...overrides,
  }
}

describe('getTxListDisplayAmountSats', () => {
  it('shows net transfer excluding fee for BDK-like sent tx', () => {
    const tx = txFixture({
      sentSats: 100_000,
      receivedSats: 89_850,
      feeSats: 150,
    })
    expect(getTxListDisplayAmountSats(tx)).toBe(10_000)
    expect(getTxGrossWalletDebitSats(tx)).toBe(10_150)
  })

  it('does not subtract fee for lab sent tx', () => {
    const tx = txFixture({
      sentSats: 10_000,
      receivedSats: 0,
      feeSats: 150,
      isLabTx: true,
    })
    expect(getTxListDisplayAmountSats(tx)).toBe(10_000)
    expect(getTxGrossWalletDebitSats(tx)).toBe(10_000)
  })

  it('subtracts fee for change-free on-chain sent tx', () => {
    const tx = txFixture({
      sentSats: 10_150,
      receivedSats: 0,
      feeSats: 150,
      isLabTx: false,
    })
    expect(getTxListDisplayAmountSats(tx)).toBe(10_000)
    expect(getTxGrossWalletDebitSats(tx)).toBe(10_150)
  })

  it('shows received amount unchanged', () => {
    const tx = txFixture({
      sentSats: 0,
      receivedSats: 50_000,
      feeSats: 200,
    })
    expect(getTxListDisplayAmountSats(tx)).toBe(50_000)
  })

  it('falls back to gross debit when BDK-like sent has unknown fee', () => {
    const tx = txFixture({
      sentSats: 100_000,
      receivedSats: 89_850,
      feeSats: null,
    })
    expect(getTxListDisplayAmountSats(tx)).toBe(10_150)
  })
})

describe('onchainConfirmationCount', () => {
  it('counts pending as zero and waits for a tip on a confirmed row', () => {
    const pending = txFixture({ isConfirmed: false, confirmationBlockHeight: null })
    expect(onchainConfirmationCount(pending, 200)).toBe(0)

    const confirmed = txFixture({ isConfirmed: true, confirmationBlockHeight: 100 })
    expect(onchainConfirmationCount(confirmed, null)).toBeNull()
    expect(onchainConfirmationCount(confirmed, 99)).toBeNull()
    expect(onchainConfirmationCount(confirmed, 150)).toBe(51)
  })
})

describe('getEsploraUrl', () => {
  it('returns same-origin proxy base for default mainnet', () => {
    expect(getEsploraUrl('mainnet', null)).toBe(
      `${window.location.origin}/api/esplora/default/mainnet`,
    )
  })

  it('returns same-origin proxy base for default regtest', () => {
    expect(getEsploraUrl('regtest', null)).toBe(
      `${window.location.origin}/api/esplora/default/regtest`,
    )
  })

  it('passes through custom regtest Esplora URL', () => {
    expect(getEsploraUrl('regtest', 'http://127.0.0.1:7030/api')).toBe(
      'http://127.0.0.1:7030/api',
    )
  })

  it('maps whitelisted custom mempool mainnet to proxy', () => {
    expect(getEsploraUrl('mainnet', 'https://mempool.space/api')).toBe(
      `${window.location.origin}/api/esplora/default/mainnet`,
    )
  })

  it('ignores a stored testnet3 base and uses the testnet4 default', () => {
    expect(getEsploraUrl('testnet', 'https://blockstream.info/testnet/api')).toBe(
      `${window.location.origin}/api/esplora/default/testnet`,
    )
    expect(getEsploraUrl('testnet', 'https://mempool.space/testnet/api')).toBe(
      `${window.location.origin}/api/esplora/default/testnet`,
    )
  })

  it('ignores a stored testnet3 base on signet and uses the signet default', () => {
    expect(getEsploraUrl('signet', 'https://blockstream.info/testnet/api')).toBe(
      `${window.location.origin}/api/esplora/default/signet`,
    )
  })

  it('keeps a saved Mutinynet URL while the wallet is on Signet', () => {
    expect(getEsploraUrl('signet', 'https://mutinynet.com/api')).toBe(
      'https://mutinynet.com/api',
    )
  })

  it('keeps a saved Signet URL while the wallet is on Mutinynet', () => {
    expect(getEsploraUrl('mutinynet', 'https://mempool.space/signet/api')).toBe(
      'https://mempool.space/signet/api',
    )
  })

  it('maps public signet base to the default proxy', () => {
    expect(getEsploraUrl('signet', 'https://mempool.space/signet/api')).toBe(
      `${window.location.origin}/api/esplora/default/signet`,
    )
  })

  it('passes through non-whitelisted custom URL', () => {
    expect(getEsploraUrl('mainnet', 'https://example.com/api')).toBe(
      'https://example.com/api',
    )
  })
})

describe('validateEsploraUrl', () => {
  it('accepts valid https URL for mainnet', () => {
    expect(() =>
      validateEsploraUrl('https://mempool.space/api', 'mainnet'),
    ).not.toThrow()
  })

  it('accepts valid https URL for testnet', () => {
    expect(() =>
      validateEsploraUrl('https://mempool.space/testnet4/api', 'testnet'),
    ).not.toThrow()
  })

  it('accepts valid https URL for signet', () => {
    expect(() =>
      validateEsploraUrl('https://mempool.space/signet/api', 'signet'),
    ).not.toThrow()
  })

  it('accepts Mutinynet Esplora URL for mutinynet', () => {
    expect(() =>
      validateEsploraUrl('https://mutinynet.com/api', 'mutinynet'),
    ).not.toThrow()
  })

  it('accepts http URL for regtest', () => {
    expect(() =>
      validateEsploraUrl('http://localhost:7030/api', 'regtest'),
    ).not.toThrow()
  })

  it('accepts https URL for regtest', () => {
    expect(() =>
      validateEsploraUrl('https://localhost:7030/api', 'regtest'),
    ).not.toThrow()
  })

  it('rejects http URL for mainnet', () => {
    expect(() =>
      validateEsploraUrl('http://example.com/api', 'mainnet'),
    ).toThrow(/requires HTTPS/)
  })

  it('rejects http URL for testnet', () => {
    expect(() =>
      validateEsploraUrl('http://example.com/testnet', 'testnet'),
    ).toThrow(/requires HTTPS/)
  })

  it('rejects invalid URL', () => {
    expect(() => validateEsploraUrl('not-a-url', 'mainnet')).toThrow(
      'Invalid URL',
    )
  })

  it('rejects empty string', () => {
    expect(() => validateEsploraUrl('', 'mainnet')).toThrow('Invalid URL')
  })
})

describe('fetchEsploraTipBlockHeight', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('fetches and parses plain-text tip height', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        text: async () => ' 987654 \n',
      }),
    )

    const height = await fetchEsploraTipBlockHeight('https://example.com/api')
    expect(height).toBe(987654)
    expect(vi.mocked(fetch)).toHaveBeenCalledWith(
      'https://example.com/api/blocks/tip/height',
    )
  })
})

describe('fetchEsploraChainTip', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('reads the tip height and hash together', async () => {
    const hash = 'ab'.repeat(32)
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/blocks/tip/hash')) {
          return { ok: true, text: async () => ` ${hash.toUpperCase()} \n` }
        }
        return { ok: true, text: async () => '100' }
      }),
    )

    await expect(fetchEsploraChainTip('https://example.com/api')).resolves.toEqual({
      height: 100,
      hash,
    })
  })
})

describe('formatSats', () => {
  it('formats as a plain integer string (no grouping, no fraction)', () => {
    expect(formatSats(1234)).toBe('1234')
    expect(formatSats(1000.9)).toBe('1000')
    expect(formatSats(546)).toBe('546')
  })

  it('returns 0 for invalid inputs', () => {
    expect(formatSats(-1)).toBe('0')
    expect(formatSats(Number.NaN)).toBe('0')
  })
})

describe('parseBTC', () => {
  it('parses valid BTC string to sats', () => {
    expect(parseBTC('0')).toBe(0)
    expect(parseBTC('1')).toBe(100_000_000)
    expect(parseBTC('0.5')).toBe(50_000_000)
    expect(parseBTC('0.00000001')).toBe(1)
    expect(parseBTC('0.00493086')).toBe(493_086)
    expect(parseBTC('  0.1  ')).toBe(10_000_000)
  })

  it('returns 0 for NaN', () => {
    expect(parseBTC('abc')).toBe(0)
    expect(parseBTC('nope')).toBe(0)
  })

  it('returns 0 for negative values', () => {
    expect(parseBTC('-1')).toBe(0)
    expect(parseBTC('-0.00000001')).toBe(0)
  })

  it('returns 0 for non-finite values', () => {
    expect(parseBTC('Infinity')).toBe(0)
    expect(parseBTC('-Infinity')).toBe(0)
  })

  it('returns 0 for empty or whitespace-only string', () => {
    expect(parseBTC('')).toBe(0)
    expect(parseBTC('   ')).toBe(0)
  })

  it('clamps very large values to MAX_SAFE_INTEGER', () => {
    const huge = '100000000'
    const sats = parseBTC(huge)
    expect(sats).toBe(Number.MAX_SAFE_INTEGER)
    expect(sats).toBeLessThanOrEqual(Number.MAX_SAFE_INTEGER)
  })
})

describe('msatsAmountNumberFromSatsExact', () => {
  it(`accepts maximal sats with exact product (${MAX_SATS_MSAT_AMOUNT_NUMBER} × msat)`, () => {
    expect(msatsAmountNumberFromSatsExact(MAX_SATS_MSAT_AMOUNT_NUMBER)).toBe(
      MAX_SATS_MSAT_AMOUNT_NUMBER * MSATS_PER_SAT,
    )
    expect(
      MAX_SATS_MSAT_AMOUNT_NUMBER * MSATS_PER_SAT,
    ).toBeLessThanOrEqual(Number.MAX_SAFE_INTEGER)
  })

  it('rejects sats whose msat product is not IEEE-safe', () => {
    expect(() =>
      msatsAmountNumberFromSatsExact(MAX_SATS_MSAT_AMOUNT_NUMBER + 1),
    ).toThrow(RangeError)
  })

  it('rejects non-integers', () => {
    expect(() => msatsAmountNumberFromSatsExact(1.5)).toThrow(RangeError)
  })

  it('accepts zero', () => {
    expect(msatsAmountNumberFromSatsExact(0)).toBe(0)
  })
})

