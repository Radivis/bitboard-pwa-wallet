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

type Deferred = {
  promise: Promise<void>
  resolve: () => void
  reject: (error: Error) => void
}

function deferred(): Deferred {
  let resolve!: () => void
  let reject!: (error: Error) => void
  const promise = new Promise<void>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}

function flushTasks(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

describe('rail worker controller after terminate', () => {
  it('ignores a ready rejection from a connection that was already terminated', async () => {
    const readies: Deferred[] = []
    let retries = 0
    const proxy = { ping: async () => true }
    const controller = createRailWorkerController({
      logPrefix: 'test',
      workerName: 'Test',
      createConnection: (): RailWorkerConnection<typeof proxy> => {
        const ready = deferred()
        readies.push(ready)
        return {
          proxy,
          ready: ready.promise,
          retry: async () => {
            retries += 1
          },
          terminate: () => {},
        }
      },
    })

    controller.get()
    controller.terminate()
    const secondReady = controller.whenReady()
    readies[1].resolve()
    await secondReady
    await flushTasks()

    readies[0].reject(new Error('Test worker failed to start: attach was cancelled'))
    await flushTasks()
    await controller.whenReady()

    expect(controller.getHealthStatus().status).toBe('healthy')
    expect(retries).toBe(0)
  })
})
