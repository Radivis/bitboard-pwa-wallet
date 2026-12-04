import type {
  LightningBackendService,
  LightningPayment,
} from '@/lib/lightning/lightning-backend-service'
import { isE2eNwcMockBuild } from '@/lib/lightning/e2e-nwc-mock-env'
import type { E2eNwcMockCall } from '@/workers/lightning/e2e-mock-host'

type E2eNwcMockState = {
  shouldFail: boolean
  alias: string
  blockHeight: number
  balanceSats: number
  payments: LightningPayment[]
}

function createInitialE2eMockPayment(): LightningPayment {
  return {
    paymentHash: 'e2e-mock-payment-1',
    isPending: false,
    amountSats: 21,
    memo: 'Initial mock payment',
    timestamp: Math.floor(Date.now() / 1000),
    bolt11: 'lnbc1e2emockpayment1',
    direction: 'incoming',
    feesPaidSats: 0,
  }
}

const e2eNwcMockState: E2eNwcMockState = {
  shouldFail: false,
  alias: 'E2E NWC Mock',
  blockHeight: 100,
  balanceSats: 1234,
  payments: [createInitialE2eMockPayment()],
}

type E2eNwcMockControl = {
  setFailing: (value: boolean) => void
  setBalanceSats: (value: number) => void
  addPayment: (payment: LightningPayment) => void
  reset: () => void
}

export function ensureE2eNwcMockControl(): void {
  if (!isE2eNwcMockBuild() || typeof window === 'undefined') return
  if (window.__E2E_NWC__ != null) return
  const control: E2eNwcMockControl = {
    setFailing: (value) => {
      e2eNwcMockState.shouldFail = value
    },
    setBalanceSats: (value) => {
      e2eNwcMockState.balanceSats = Math.max(0, Math.floor(value))
    },
    addPayment: (payment) => {
      e2eNwcMockState.payments = [payment, ...e2eNwcMockState.payments]
    },
    reset: () => {
      e2eNwcMockState.shouldFail = false
      e2eNwcMockState.alias = 'E2E NWC Mock'
      e2eNwcMockState.blockHeight = 100
      e2eNwcMockState.balanceSats = 1234
      e2eNwcMockState.payments = [createInitialE2eMockPayment()]
    },
  }
  window.__E2E_NWC__ = control
}

function throwIfE2eNwcMockFailing(): void {
  if (e2eNwcMockState.shouldFail) {
    throw new Error('E2E NWC mock: simulated connection error')
  }
}

function createE2eNwcMockBackendService(): LightningBackendService {
  ensureE2eNwcMockControl()
  return {
    async getBalance() {
      throwIfE2eNwcMockFailing()
      return { balanceSats: e2eNwcMockState.balanceSats }
    },
    async createInvoice(params) {
      throwIfE2eNwcMockFailing()
      const paymentHash = `e2e-invoice-${Date.now()}`
      const fixed = params.amountSats
      if (fixed == null || fixed < 1) {
        return {
          bolt11: 'lnbc1e2einvoiceamountless',
          paymentHash,
        }
      }
      const sats = Math.max(0, Math.floor(fixed))
      return {
        bolt11: `lnbc1e2einvoice${sats}`,
        paymentHash,
      }
    },
    async payInvoice() {
      throwIfE2eNwcMockFailing()
      return { preimage: `e2e-preimage-${Date.now()}` }
    },
    async listPayments() {
      throwIfE2eNwcMockFailing()
      return [...e2eNwcMockState.payments]
    },
    async testConnection() {
      if (e2eNwcMockState.shouldFail) {
        return { ok: false, error: 'E2E NWC mock: simulated connection error' }
      }
      return {
        ok: true,
        walletName: e2eNwcMockState.alias,
        nwcBlockHeight: e2eNwcMockState.blockHeight,
        lightningNetworkMode: 'signet',
      }
    },
    async getChainTipBlockHeight() {
      throwIfE2eNwcMockFailing()
      return e2eNwcMockState.blockHeight
    },
    close() {},
  }
}

/** Runs one mock NWC call. Installing the control publishes `window.__E2E_NWC__`. */
export async function runE2eNwcMock(call: E2eNwcMockCall): Promise<unknown> {
  const service = createE2eNwcMockBackendService()
  switch (call.method) {
    case 'getBalance':
      return service.getBalance()
    case 'listPayments':
      return service.listPayments()
    case 'createInvoice':
      return service.createInvoice({
        amountSats: call.amountSats,
        memo: call.memo,
        expiry: call.expiry,
      })
    case 'payInvoice':
      return service.payInvoice('')
    case 'testConnection':
      return service.testConnection()
    case 'getChainTipBlockHeight':
      throwIfE2eNwcMockFailing()
      return e2eNwcMockState.blockHeight
    default: {
      const unexpected: never = call
      throw new Error(`Unsupported E2E NWC mock call: ${JSON.stringify(unexpected)}`)
    }
  }
}
