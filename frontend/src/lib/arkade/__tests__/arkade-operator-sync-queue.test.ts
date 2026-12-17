import { describe, expect, it } from 'vitest'
import { createArkadeOperatorSyncQueue } from '@/lib/arkade/arkade-operator-sync-queue'

describe('arkade-operator-sync-queue', () => {
  it('starts a later sync only after the earlier one settles', async () => {
    const queue = createArkadeOperatorSyncQueue()
    const order: string[] = []
    let releaseFirst!: () => void
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve
    })

    const first = queue.enqueue(async () => {
      order.push('first-start')
      await firstGate
      order.push('first-end')
      return 'first'
    })
    const second = queue.enqueue(async () => {
      order.push('second-start')
      return 'second'
    })

    await Promise.resolve()
    expect(order).toEqual(['first-start'])
    releaseFirst()

    await expect(first).resolves.toBe('first')
    await expect(second).resolves.toBe('second')
    expect(order).toEqual(['first-start', 'first-end', 'second-start'])
  })

  it('runs the next sync after an earlier sync fails', async () => {
    const queue = createArkadeOperatorSyncQueue()
    const order: string[] = []

    const failed = queue.enqueue(async () => {
      order.push('failed')
      throw new Error('indexer timeout')
    })
    const next = queue.enqueue(async () => {
      order.push('next')
      return 'ok'
    })

    await expect(failed).rejects.toThrow('indexer timeout')
    await expect(next).resolves.toBe('ok')
    expect(order).toEqual(['failed', 'next'])
  })
})
