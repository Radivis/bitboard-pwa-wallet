import { describe, expect, it, vi } from 'vitest'
import {
  PEER_ERROR_KIND,
  reportUncaughtErrorsOn,
  watchPeerPortForCrashes,
} from '@/workers/peer-crash-report'

function nextMessage(port: MessagePort): Promise<unknown> {
  return new Promise((resolve) => {
    port.addEventListener('message', (event) => resolve(event.data), { once: true })
    port.start()
  })
}

function nextTask(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

describe('peer crash report on the page port', () => {
  it('a peer-error message on the page port reports a crash', async () => {
    const channel = new MessageChannel()
    const onCrash = vi.fn()
    watchPeerPortForCrashes(channel.port2, onCrash)

    channel.port1.postMessage({ kind: PEER_ERROR_KIND, message: 'boom in child' })
    await vi.waitFor(() => expect(onCrash).toHaveBeenCalled())

    expect(onCrash).toHaveBeenCalledWith('boom in child')
  })

  it('a messageerror on the page port reports a deserialization failure', () => {
    // Node's MessagePort rejects jsdom events, so a jsdom EventTarget stands in for the port.
    const pagePort = Object.assign(new EventTarget(), { start: () => {} }) as unknown as MessagePort
    const onCrash = vi.fn()
    watchPeerPortForCrashes(pagePort, onCrash)

    pagePort.dispatchEvent(new MessageEvent('messageerror'))

    expect(onCrash).toHaveBeenCalledWith('Message deserialization failed')
  })

  it('Comlink replies on the page port are not crash reports', async () => {
    const channel = new MessageChannel()
    const onCrash = vi.fn()
    watchPeerPortForCrashes(channel.port2, onCrash)
    const reply = nextMessage(channel.port2)

    channel.port1.postMessage({ id: 'comlink-call-1', type: 'RAW', value: true })
    await reply
    await nextTask()

    expect(onCrash).not.toHaveBeenCalled()
  })
})

describe('peer crash report in the child', () => {
  it('an uncaught error in the worker scope is posted on the API port', async () => {
    const workerScope = new EventTarget()
    const apiChannel = new MessageChannel()
    reportUncaughtErrorsOn(workerScope, apiChannel.port2)
    const posted = nextMessage(apiChannel.port1)

    workerScope.dispatchEvent(new ErrorEvent('error', { message: 'Uncaught TypeError: boom' }))

    await expect(posted).resolves.toEqual({
      kind: PEER_ERROR_KIND,
      message: 'Uncaught TypeError: boom',
    })
  })

  it("falls back to the error object's message when the event has none", async () => {
    const workerScope = new EventTarget()
    const apiChannel = new MessageChannel()
    reportUncaughtErrorsOn(workerScope, apiChannel.port2)
    const posted = nextMessage(apiChannel.port1)

    workerScope.dispatchEvent(new ErrorEvent('error', { error: new Error('from error object') }))

    await expect(posted).resolves.toEqual({
      kind: PEER_ERROR_KIND,
      message: 'from error object',
    })
  })
})
