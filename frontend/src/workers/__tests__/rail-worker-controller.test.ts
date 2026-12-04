import { describe, expect, it } from 'vitest'
import {
  createRailWorkerController,
  type RailWorkerConnection,
} from '@/workers/rail-worker-controller'

describe('rail worker controller attach retry', () => {
  it('retries a failed child on the same page proxy', async () => {
    let attempts = 0
    const proxy = { ping: async () => true }
    const controller = createRailWorkerController({
      logPrefix: 'test',
      workerName: 'Test',
      createConnection: (): RailWorkerConnection<typeof proxy> => {
        attempts += 1
        const ready =
          attempts === 1 ? Promise.reject(new Error('port setup failed')) : Promise.resolve()
        return {
          proxy,
          ready,
          retry: () => {
            attempts += 1
            return Promise.resolve()
          },
          terminate: () => {},
        }
      },
    })

    await expect(controller.whenReady()).rejects.toThrow('port setup failed')
    expect(controller.get()).toBe(proxy)
    await expect(controller.whenReady()).resolves.toBeUndefined()
    await expect(controller.whenReady()).resolves.toBeUndefined()
    expect(attempts).toBe(2)
    expect(controller.get()).toBe(proxy)
  })
})
