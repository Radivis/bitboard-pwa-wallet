import { describe, expect, it } from 'vitest'
import {
  awaitLightningRpcQuiescence,
  trackLightningRpc,
} from '@/lib/lightning/lightning-rpc-inflight'

describe('lightning RPC in flight', () => {
  it('awaitLightningRpcQuiescence waits for the tracked call', async () => {
    let releaseCall: () => void = () => undefined
    const trackedCall = trackLightningRpc(
      new Promise<void>((resolve) => {
        releaseCall = resolve
      }),
    )
    let settled = false
    const waiting = awaitLightningRpcQuiescence().then(() => {
      settled = true
    })

    await Promise.resolve()
    expect(settled).toBe(false)

    releaseCall()
    await trackedCall
    await waiting
    expect(settled).toBe(true)
  })
})