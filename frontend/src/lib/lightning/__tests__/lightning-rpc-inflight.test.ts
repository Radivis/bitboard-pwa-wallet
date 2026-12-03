import { afterEach, describe, expect, it } from 'vitest'
import {
  awaitLightningPaymentQuiescence,
  LightningWorkerTerminatedError,
  rejectOnLightningWorkerTermination,
  rejectPendingLightningWorkerCalls,
  resetLightningRpcInFlightForTests,
  trackLightningPayment,
} from '@/lib/lightning/lightning-rpc-inflight'

afterEach(() => {
  resetLightningRpcInFlightForTests()
})

describe('lightning RPC in flight', () => {
  it('awaitLightningPaymentQuiescence waits for the tracked payment', async () => {
    let releasePayment: () => void = () => undefined
    const trackedPayment = trackLightningPayment(
      new Promise<void>((resolve) => {
        releasePayment = resolve
      }),
    )
    let settled = false
    const waiting = awaitLightningPaymentQuiescence().then(() => {
      settled = true
    })

    await Promise.resolve()
    expect(settled).toBe(false)

    releasePayment()
    await trackedPayment
    await waiting
    expect(settled).toBe(true)
  })

  it('worker termination rejects calls still waiting on the lightning worker', async () => {
    const neverSettlingWorkerCall = new Promise<never>(() => undefined)
    const pendingCall = rejectOnLightningWorkerTermination(neverSettlingWorkerCall)

    rejectPendingLightningWorkerCalls()

    await expect(pendingCall).rejects.toBeInstanceOf(LightningWorkerTerminatedError)
  })
})
