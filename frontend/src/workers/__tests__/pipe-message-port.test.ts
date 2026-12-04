import { describe, expect, it } from 'vitest'
import { collectTransferables, pipeMessagePorts } from '@/workers/pipe-message-port'

describe('pipeMessagePorts', () => {
  it('forwards a detached byte buffer and a port', async () => {
    const page = new MessageChannel()
    const child = new MessageChannel()
    const stop = pipeMessagePorts(page.port1, child.port1)
    const carried = new MessageChannel()
    const payload = new Uint8Array([9, 8, 7])

    const received = new Promise<MessageEvent>((resolve) => {
      child.port2.addEventListener('message', resolve, { once: true })
      child.port2.start()
    })
    page.port2.postMessage({ payload, carried: carried.port1 }, [payload.buffer, carried.port1])

    const event = await received
    const data = event.data as { payload: Uint8Array; carried: MessagePort }
    expect(Array.from(data.payload)).toEqual([9, 8, 7])
    const roundTrip = new Promise<number>((resolve) => {
      data.carried.addEventListener('message', (message) => resolve(message.data as number), {
        once: true,
      })
      data.carried.start()
    })
    carried.port2.postMessage(4)
    await expect(roundTrip).resolves.toBe(4)
    stop()
  })

  it('collects each buffer once when two views share it', () => {
    const buffer = new ArrayBuffer(4)
    const found = new Set<Transferable>()
    collectTransferables(
      { first: new Uint8Array(buffer, 0, 2), second: new Uint8Array(buffer, 2, 2) },
      found,
    )
    expect([...found]).toEqual([buffer])
  })
})
