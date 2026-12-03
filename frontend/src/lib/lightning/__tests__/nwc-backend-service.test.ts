import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockGetBalance = vi.fn()
const mockMakeInvoice = vi.fn()
const mockExecuteNip47Request = vi.fn()
const mockPayInvoice = vi.fn()
const mockListTransactions = vi.fn()
const mockGetInfo = vi.fn()
const mockClose = vi.fn()

vi.mock('@getalby/sdk', () => {
  return {
    NWCClient: class MockNWCClient {
      getBalance = mockGetBalance
      makeInvoice = mockMakeInvoice
      executeNip47Request = mockExecuteNip47Request
      payInvoice = mockPayInvoice
      listTransactions = mockListTransactions
      getInfo = mockGetInfo
      close = mockClose
    },
  }
})

import { MAX_SATS_MSAT_AMOUNT_NUMBER } from '@/lib/wallet/bitcoin-utils'
import { MAX_NWC_CONNECTION_STRING_LENGTH } from '../lightning-input-limits'
import { isValidNwcConnectionString } from '../lightning-backend-service'
import {
  AMOUNTLESS_INVOICE_UNSUPPORTED_BY_WALLET_MESSAGE,
  createBackendService,
  fetchNwcChainTipBlockHeight,
  type NwcBackendConnection,
} from '@/workers/lightning/nwc-client'
import type { WireNwcTransaction } from '../lightning-wire-types'

const TEST_CONFIG: NwcBackendConnection = {
  type: 'nwc',
  connectionString:
    'nostr+walletconnect://abc123?relay=wss%3A%2F%2Frelay.example.com&secret=def456',
}

describe('NWC backend service', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('getBalance', () => {
    it('converts millisatoshis to satoshis', async () => {
      mockGetBalance.mockResolvedValue({ balance: 50_000_000 })

      const service = createBackendService(TEST_CONFIG)
      const result = await service.getBalance()

      expect(result).toEqual({ balanceSats: 50_000 })
      expect(mockGetBalance).toHaveBeenCalledOnce()
    })

    it('floors fractional satoshis', async () => {
      mockGetBalance.mockResolvedValue({ balance: 1_500 })

      const service = createBackendService(TEST_CONFIG)
      const result = await service.getBalance()

      expect(result).toEqual({ balanceSats: 1 })
    })
  })

  describe('createInvoice', () => {
    it('converts sats to msats and passes description and expiry', async () => {
      mockMakeInvoice.mockResolvedValue({
        invoice: 'lntb500n1mock...',
        payment_hash: 'hash123',
        type: 'incoming',
        state: 'pending',
        description: 'test',
        description_hash: '',
        preimage: '',
        amount: 500_000,
        fees_paid: 0,
        settled_at: 0,
        created_at: 1700000000,
        expires_at: 1700003600,
      })

      const service = createBackendService(TEST_CONFIG)
      const result = await service.createInvoice({
        amountSats: 500,
        memo: 'test payment',
        expiry: 3600,
      })

      expect(mockMakeInvoice).toHaveBeenCalledWith({
        amount: 500_000,
        description: 'test payment',
        expiry: 3600,
      })
      expect(result).toEqual({
        bolt11: 'lntb500n1mock...',
        paymentHash: 'hash123',
      })
    })

    it('requests amountless invoice via executeNip47Request without calling makeInvoice', async () => {
      mockExecuteNip47Request.mockResolvedValue({
        invoice: 'lntb1amountlessmock',
        payment_hash: 'hash_amtless',
        type: 'incoming',
        state: 'pending',
        description: '',
        description_hash: '',
        preimage: '',
        amount: 0,
        fees_paid: 0,
        settled_at: 0,
        created_at: 1700000000,
        expires_at: 1700003600,
      })

      const service = createBackendService(TEST_CONFIG)
      const result = await service.createInvoice({
        memo: 'tips',
        expiry: 7200,
      })

      expect(mockMakeInvoice).not.toHaveBeenCalled()
      expect(mockExecuteNip47Request).toHaveBeenCalledOnce()
      expect(mockExecuteNip47Request).toHaveBeenCalledWith(
        'make_invoice',
        { description: 'tips', expiry: 7200 },
        expect.any(Function),
      )
      expect(result).toEqual({
        bolt11: 'lntb1amountlessmock',
        paymentHash: 'hash_amtless',
      })
    })

    it('omits description for amountless invoice when memo is empty', async () => {
      mockExecuteNip47Request.mockResolvedValue({
        invoice: 'lntb1amountless2',
        payment_hash: 'h2',
        type: 'incoming',
        state: 'pending',
        description: '',
        description_hash: '',
        preimage: '',
        amount: 0,
        fees_paid: 0,
        settled_at: 0,
        created_at: 1700000000,
        expires_at: 1700003600,
      })

      const service = createBackendService(TEST_CONFIG)
      await service.createInvoice({ memo: '', expiry: 3600 })

      expect(mockExecuteNip47Request).toHaveBeenCalledWith(
        'make_invoice',
        { expiry: 3600 },
        expect.any(Function),
      )
    })

    it('retries amountless invoice with explicit 0 msats when the wallet rejects a missing amount', async () => {
      mockExecuteNip47Request
        .mockRejectedValueOnce(new Error('the amount must be at least 1 satoshi'))
        .mockResolvedValueOnce({
          invoice: 'lntb1amountlessretry',
          payment_hash: 'hash_retry',
          type: 'incoming',
          state: 'pending',
          description: 'tips',
          description_hash: '',
          preimage: '',
          amount: 0,
          fees_paid: 0,
          settled_at: 0,
          created_at: 1700000000,
          expires_at: 1700003600,
        })

      const service = createBackendService(TEST_CONFIG)
      const result = await service.createInvoice({
        memo: 'tips',
        expiry: 7200,
      })

      expect(mockMakeInvoice).not.toHaveBeenCalled()
      expect(mockExecuteNip47Request).toHaveBeenNthCalledWith(
        1,
        'make_invoice',
        { description: 'tips', expiry: 7200 },
        expect.any(Function),
      )
      expect(mockExecuteNip47Request).toHaveBeenNthCalledWith(
        2,
        'make_invoice',
        { amount: 0, description: 'tips', expiry: 7200 },
        expect.any(Function),
      )
      expect(result).toEqual({
        bolt11: 'lntb1amountlessretry',
        paymentHash: 'hash_retry',
      })
    })

    it('reports when the wallet rejects both a missing amount and an explicit zero', async () => {
      mockExecuteNip47Request.mockRejectedValue(
        new Error('the amount must be at least 1 satoshi'),
      )

      const service = createBackendService(TEST_CONFIG)
      await expect(
        service.createInvoice({ memo: '', expiry: 3600 }),
      ).rejects.toThrow(AMOUNTLESS_INVOICE_UNSUPPORTED_BY_WALLET_MESSAGE)

      expect(mockExecuteNip47Request).toHaveBeenNthCalledWith(
        2,
        'make_invoice',
        { amount: 0, expiry: 3600 },
        expect.any(Function),
      )
    })

    it('treats a zero sat amount as amountless', async () => {
      mockExecuteNip47Request.mockResolvedValue({
        invoice: 'lntb1amountlesszero',
        payment_hash: 'hash_zero',
        type: 'incoming',
        state: 'pending',
        description: '',
        description_hash: '',
        preimage: '',
        amount: 0,
        fees_paid: 0,
        settled_at: 0,
        created_at: 1700000000,
        expires_at: 1700003600,
      })

      const service = createBackendService(TEST_CONFIG)
      await service.createInvoice({ amountSats: 0, memo: 'zero', expiry: 3600 })

      expect(mockMakeInvoice).not.toHaveBeenCalled()
      expect(mockExecuteNip47Request).toHaveBeenCalledWith(
        'make_invoice',
        { description: 'zero', expiry: 3600 },
        expect.any(Function),
      )
    })

    it('passes exact msat amount for maximal safe integer sats→msats product', async () => {
      mockMakeInvoice.mockResolvedValue({
        invoice: 'lntbMaxExact1mock',
        payment_hash: 'hx',
        type: 'incoming',
        state: 'pending',
        description: '',
        description_hash: '',
        preimage: '',
        amount: 0,
        fees_paid: 0,
        settled_at: 0,
        created_at: 1700000000,
        expires_at: 1700003600,
      })
      const service = createBackendService(TEST_CONFIG)
      await service.createInvoice({
        amountSats: MAX_SATS_MSAT_AMOUNT_NUMBER,
        memo: 'stress',
      })
      expect(mockMakeInvoice).toHaveBeenCalledWith(
        expect.objectContaining({
          amount: MAX_SATS_MSAT_AMOUNT_NUMBER * 1000,
        }),
      )
    })

    it('throws when invoice sats would exceed IEEE-safe msat conversion', async () => {
      const service = createBackendService(TEST_CONFIG)
      await expect(
        service.createInvoice({
          amountSats: MAX_SATS_MSAT_AMOUNT_NUMBER + 1,
          memo: '',
        }),
      ).rejects.toThrow(RangeError)
      expect(mockMakeInvoice).not.toHaveBeenCalled()
    })
  })

  describe('payInvoice', () => {
    it('passes invoice string and returns preimage from NIP-47 pay_invoice', async () => {
      mockPayInvoice.mockResolvedValue({
        preimage: 'preimage_abc',
        fees_paid: 100,
      })

      const service = createBackendService(TEST_CONFIG)
      const result = await service.payInvoice('lntb500n1invoice...')

      expect(mockPayInvoice).toHaveBeenCalledWith({
        invoice: 'lntb500n1invoice...',
      })
      expect(result).toEqual({ preimage: 'preimage_abc' })
    })

    it('passes amount in millisatoshis for amountless invoices (NIP-47)', async () => {
      mockPayInvoice.mockResolvedValue({
        preimage: 'preimage_xyz',
        fees_paid: 0,
      })

      const service = createBackendService(TEST_CONFIG)
      const result = await service.payInvoice('lntb1amountless...', {
        amountMsats: 5_000_000,
      })

      expect(mockPayInvoice).toHaveBeenCalledWith({
        invoice: 'lntb1amountless...',
        amount: 5_000_000,
      })
      expect(result).toEqual({ preimage: 'preimage_xyz' })
    })
  })

  describe('listPayments', () => {
    it('maps NWC transactions to LightningPayment format', async () => {
      const wireIncomingTx: WireNwcTransaction = {
        type: 'incoming',
        state: 'settled',
        invoice: 'lntb...',
        description: 'Coffee',
        description_hash: '',
        preimage: 'pre1',
        payment_hash: 'hash1',
        amount: 5_000_000,
        fees_paid: 0,
        settled_at: 1700000100,
        created_at: 1700000000,
        expires_at: 1700003600,
      }
      const wireOutgoingTx: WireNwcTransaction = {
        type: 'outgoing',
        state: 'pending',
        invoice: 'lntb2...',
        description: 'Pizza',
        description_hash: '',
        preimage: '',
        payment_hash: 'hash2',
        amount: 10_000_000,
        fees_paid: 1000,
        settled_at: 0,
        created_at: 1700000050,
        expires_at: 1700003650,
      }
      mockListTransactions.mockResolvedValue({
        transactions: [wireIncomingTx, wireOutgoingTx],
        total_count: 2,
      })

      const service = createBackendService(TEST_CONFIG)
      const payments = await service.listPayments()

      expect(payments).toHaveLength(2)
      expect(payments[0]).toEqual({
        paymentHash: 'hash1',
        isPending: false,
        amountSats: 5_000,
        memo: 'Coffee',
        timestamp: 1700000000,
        bolt11: 'lntb...',
        direction: 'incoming',
        feesPaidSats: 0,
      })
      expect(payments[1]).toEqual({
        paymentHash: 'hash2',
        isPending: true,
        amountSats: 10_000,
        memo: 'Pizza',
        timestamp: 1700000050,
        bolt11: 'lntb2...',
        direction: 'outgoing',
        feesPaidSats: 1,
      })
    })
  })

  describe('testConnection', () => {
    it('returns success with alias on getInfo success', async () => {
      mockGetInfo.mockResolvedValue({
        alias: 'My Alby Hub',
        color: '#000000',
        pubkey: 'abc',
        network: 'mainnet',
        block_height: 800000,
        block_hash: 'hash',
        methods: ['pay_invoice', 'make_invoice', 'get_balance'],
      })

      const service = createBackendService(TEST_CONFIG)
      const result = await service.testConnection()

      expect(result).toEqual({
        ok: true,
        walletName: 'My Alby Hub',
        nwcBlockHeight: 800000,
        lightningNetworkMode: 'mainnet',
      })
    })

    it('falls back to default name when alias is empty', async () => {
      mockGetInfo.mockResolvedValue({
        alias: '',
        color: '',
        pubkey: 'abc',
        network: 'mainnet',
        block_height: 800000,
        block_hash: 'hash',
        methods: [],
      })

      const service = createBackendService(TEST_CONFIG)
      const result = await service.testConnection()

      expect(result).toEqual({
        ok: true,
        walletName: 'NWC Wallet',
        nwcBlockHeight: 800000,
        lightningNetworkMode: 'mainnet',
      })
    })

    it('returns error when get_info omits network', async () => {
      mockGetInfo.mockResolvedValue({
        alias: 'x',
        color: '',
        pubkey: 'abc',
        block_height: 1,
        block_hash: 'hash',
        methods: [],
      })

      const service = createBackendService(TEST_CONFIG)
      const result = await service.testConnection()

      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error).toMatch(/did not report a network/i)
      }
    })

    it('returns error for regtest', async () => {
      mockGetInfo.mockResolvedValue({
        alias: 'reg',
        network: 'regtest',
        block_height: 1,
        block_hash: 'h',
        methods: [],
      })

      const service = createBackendService(TEST_CONFIG)
      const result = await service.testConnection()

      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error).toMatch(/regtest/i)
      }
    })

    it('returns error for unsupported network string', async () => {
      mockGetInfo.mockResolvedValue({
        alias: 'x',
        network: 'liquid',
        block_height: 1,
        block_hash: 'h',
        methods: [],
      })

      const service = createBackendService(TEST_CONFIG)
      const result = await service.testConnection()

      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error).toMatch(/liquid/)
      }
    })

    it('returns error on connection failure', async () => {
      mockGetInfo.mockRejectedValue(new Error('Relay unreachable'))

      const service = createBackendService(TEST_CONFIG)
      const result = await service.testConnection()

      expect(result).toEqual({ ok: false, error: 'Relay unreachable' })
    })
  })

  describe('fetchNwcChainTipBlockHeight', () => {
    it('returns block_height from getInfo', async () => {
      mockGetInfo.mockResolvedValue({
        alias: 'x',
        network: 'mainnet',
        block_height: 12345,
        methods: [],
      })

      const height = await fetchNwcChainTipBlockHeight(TEST_CONFIG)
      expect(height).toBe(12345)
      expect(mockClose).toHaveBeenCalledTimes(1)
    })
  })
})

describe('isValidNwcConnectionString', () => {
  it('accepts valid NWC connection string', () => {
    expect(
      isValidNwcConnectionString(
        'nostr+walletconnect://pubkey?relay=wss%3A%2F%2Frelay.example.com&secret=hex',
      ),
    ).toBe(true)
  })

  it('rejects strings without correct prefix', () => {
    expect(isValidNwcConnectionString('https://demo.lnbits.com')).toBe(false)
    expect(isValidNwcConnectionString('nostr://something')).toBe(false)
    expect(isValidNwcConnectionString('')).toBe(false)
  })

  it('rejects strings over max length', () => {
    const base = 'nostr+walletconnect://x'
    const padding = 'a'.repeat(MAX_NWC_CONNECTION_STRING_LENGTH - base.length + 1)
    expect(isValidNwcConnectionString(base + padding)).toBe(false)
  })
})
