import { describe, expect, it } from 'vitest'
import { getLightningWorkerIfExists, terminateLightningWorker } from '@/workers/lightning/factory'

describe('lightning factory', () => {
  it('does not create a worker until one is requested', () => {
    terminateLightningWorker()
    expect(getLightningWorkerIfExists()).toBeNull()
  })
})
