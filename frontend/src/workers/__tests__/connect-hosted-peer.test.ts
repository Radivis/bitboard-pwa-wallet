import { describe, expect, it, vi } from 'vitest'
import { openHostedPeer, type HostedPeerChild } from '@/workers/connect-hosted-peer'
import { PEER_INIT_KIND, PEER_READY_KIND } from '@/workers/peer-page-endpoint'

interface RecordedInit {
  message: { kind: string; secretsPort: MessagePort; apiPort: MessagePort }
  transfer: Transferable[]
}

function fakeChild(options?: { failWith?: string }) {
  const recorded: RecordedInit[] = []
  const messageListeners = new Set<(event: MessageEvent) => void>()
  const errorListeners = new Set<(event: ErrorEvent) => void>()
  let terminated = false

  const child: HostedPeerChild = {
    postMessage(message, transfer) {
      recorded.push({
        message: message as RecordedInit['message'],
        transfer,
      })
      queueMicrotask(() => {
        if (options?.failWith != null) {
          for (const listener of errorListeners) {
            listener({ message: options.failWith } as ErrorEvent)
          }
          return
        }
        for (const listener of messageListeners) {
          listener({ data: { kind: PEER_READY_KIND } } as MessageEvent)
        }
      })
    },
    addEventListener(type, listener) {
      if (type === 'message') messageListeners.add(listener as (event: MessageEvent) => void)
      if (type === 'error') errorListeners.add(listener as (event: ErrorEvent) => void)
    },
    removeEventListener(type, listener) {
      if (type === 'message') messageListeners.delete(listener as (event: MessageEvent) => void)
      if (type === 'error') errorListeners.delete(listener as (event: ErrorEvent) => void)
    },
    terminate() {
      terminated = true
    },
  }

  return {
    child,
    recorded,
    wasTerminated: () => terminated,
  }
}

describe('openHostedPeer', () => {
  it('gives the child the secrets client and keeps the page port for the public API', async () => {
    const page = new MessageChannel()
    const secretsPorts: MessagePort[] = []
    const spawned = fakeChild()
    const session = openHostedPeer({
      peer: 'crypto',
      pagePort: page.port1,
      spawn: () => spawned.child,
      exposeSecrets: (port) => {
        secretsPorts.push(port)
      },
    })

    await session.ready

    const init = spawned.recorded[0]
    expect(init.message.kind).toBe(PEER_INIT_KIND)
    expect(init.transfer).toHaveLength(2)
    expect(init.transfer[0]).toBe(init.message.secretsPort)
    expect(init.transfer[1]).toBe(init.message.apiPort)
    expect(init.transfer.includes(page.port1)).toBe(false)
    expect(secretsPorts).toHaveLength(1)
    expect(secretsPorts[0]).not.toBe(page.port1)
    expect(secretsPorts[0]).not.toBe(init.message.secretsPort)

    const secretRoundTrip = new Promise<string>((resolve) => {
      init.message.secretsPort.addEventListener('message', (event) => resolve(event.data as string), {
        once: true,
      })
      init.message.secretsPort.start()
    })
    secretsPorts[0].postMessage('payload-plaintext')
    await expect(secretRoundTrip).resolves.toBe('payload-plaintext')

    const apiRoundTrip = new Promise<string>((resolve) => {
      init.message.apiPort.addEventListener('message', (event) => resolve(event.data as string), {
        once: true,
      })
      init.message.apiPort.start()
    })
    page.port2.postMessage('public-call')
    await expect(apiRoundTrip).resolves.toBe('public-call')
  })

  it('reattaches a new child to the same page port after the first child fails', async () => {
    const page = new MessageChannel()
    const first = fakeChild({ failWith: 'boot failed' })
    const second = fakeChild()
    const spawn = vi
      .fn<() => HostedPeerChild>()
      .mockReturnValueOnce(first.child)
      .mockReturnValueOnce(second.child)
    const session = openHostedPeer({
      peer: 'bark',
      pagePort: page.port1,
      spawn,
      exposeSecrets: () => {},
      readyTimeoutMs: 50,
    })

    await expect(session.ready).rejects.toThrow('Bark worker failed to start: boot failed')
    expect(first.wasTerminated()).toBe(true)

    await session.reattach()
    const apiRoundTrip = new Promise<string>((resolve) => {
      second.recorded[0].message.apiPort.addEventListener(
        'message',
        (event) => resolve(event.data as string),
        { once: true },
      )
      second.recorded[0].message.apiPort.start()
    })
    page.port2.postMessage('after-retry')
    await expect(apiRoundTrip).resolves.toBe('after-retry')
    expect(page.port1).toBeTruthy()
  })
})
