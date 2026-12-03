import { afterEach, describe, expect, it, vi } from 'vitest'

const lightningWorker = vi.hoisted(() => ({
  getBalance: vi.fn(),
  payInvoice: vi.fn(),
}))

vi.mock('@/workers/lightning/ready', () => ({
  callReadyLightningWorker: <T>(call: (worker: typeof lightningWorker) => Promise<T>) =>
    call(lightningWorker),
}))

import {
  getLightningConnectionBalance,
  payLightningInvoice,
} from '@/lib/lightning/lightning-nwc-calls'
import {
  awaitLightningPaymentQuiescence,
  resetLightningRpcInFlightForTests,
} from '@/lib/lightning/lightning-rpc-inflight'

const CONNECTION = { walletId: 1, connectionId: 'conn-1' }

function settledFlag(promise: Promise<unknown>): () => boolean {
  let settled = false
  void promise.then(
    () => {
      settled = true
    },
    () => {
      settled = true
    },
  )
  return () => settled
}

async function flushMicrotasks(): Promise<void> {
  for (let step = 0; step < 10; step += 1) {
    await Promise.resolve()
  }
}

afterEach(() => {
  resetLightningRpcInFlightForTests()
  vi.clearAllMocks()
})

describe('lightning NWC calls', () => {
  it('payment quiescence does not wait for an in-flight balance read', async () => {
    lightningWorker.getBalance.mockReturnValue(new Promise(() => undefined))
    void getLightningConnectionBalance(CONNECTION)
    await vi.waitFor(() => expect(lightningWorker.getBalance).toHaveBeenCalledWith(CONNECTION))

    const isQuiet = settledFlag(awaitLightningPaymentQuiescence())
    await flushMicrotasks()

    expect(isQuiet()).toBe(true)
  })

  it('payment quiescence waits for an in-flight payInvoice', async () => {
    let releasePayment: (result: { preimage: string }) => void = () => undefined
    lightningWorker.payInvoice.mockReturnValue(
      new Promise((resolve) => {
        releasePayment = resolve
      }),
    )
    const payment = payLightningInvoice({ ...CONNECTION, bolt11: 'lnbc1pay' })
    await flushMicrotasks()

    const isQuiet = settledFlag(awaitLightningPaymentQuiescence())
    await flushMicrotasks()
    expect(isQuiet()).toBe(false)

    releasePayment({ preimage: 'preimage' })
    await payment
    await flushMicrotasks()
    expect(isQuiet()).toBe(true)
  })
})
