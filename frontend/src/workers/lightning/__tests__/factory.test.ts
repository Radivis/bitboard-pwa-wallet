import { describe, expect, it } from 'vitest'
import { getLightningWorkerIfExists, terminateLightningWorker } from '@/workers/lightning/factory'
import {
  LightningWorkerTerminatedError,
  rejectOnLightningWorkerTermination,
} from '@/lib/lightning/lightning-rpc-inflight'

describe('lightning factory', () => {
  it('does not create a worker until one is requested', () => {
    terminateLightningWorker()
    expect(getLightningWorkerIfExists()).toBeNull()
  })

  it('terminating the worker rejects pending lightning calls', async () => {
    const pendingCall = rejectOnLightningWorkerTermination(new Promise<never>(() => undefined))

    terminateLightningWorker()

    await expect(pendingCall).rejects.toBeInstanceOf(LightningWorkerTerminatedError)
  })
})
