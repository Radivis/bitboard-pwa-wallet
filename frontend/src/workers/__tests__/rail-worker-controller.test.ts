import { describe, expect, it, vi } from 'vitest'
import {
  createRailWorkerController,
  type RailWorkerConnection,
} from '@/workers/rail-worker-controller'

type TestProxy = { ping: () => Promise<boolean> }

describe('rail worker controller attach retry', () => {
  it('replaces a failed connection with a new one on the next whenReady', async () => {
    const proxies: TestProxy[] = []
    const terminated: TestProxy[] = []
    const onTerminate = vi.fn()
    const controller = createRailWorkerController({
      logPrefix: 'test',
      workerName: 'Test',
      createConnection: (): RailWorkerConnection<TestProxy> => {
        const proxy = { ping: async () => true }
        proxies.push(proxy)
        const ready =
          proxies.length === 1 ? Promise.reject(new Error('port setup failed')) : Promise.resolve()
        return {
          proxy,
          ready,
          terminate: () => {
            terminated.push(proxy)
          },
        }
      },
      onTerminate,
    })

    await expect(controller.whenReady()).rejects.toThrow('port setup failed')
    expect(controller.get()).toBe(proxies[0])
    await expect(controller.whenReady()).resolves.toBeUndefined()
    await expect(controller.whenReady()).resolves.toBeUndefined()

    expect(proxies).toHaveLength(2)
    expect(terminated).toEqual([proxies[0]])
    expect(onTerminate).toHaveBeenCalledTimes(1)
    expect(controller.get()).toBe(proxies[1])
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
    expect(readies).toHaveLength(2)
  })
})
