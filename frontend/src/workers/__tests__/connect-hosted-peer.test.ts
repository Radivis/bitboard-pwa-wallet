import { describe, expect, it, vi } from 'vitest'
import { openHostedPeer, type HostedPeerChild } from '@/workers/connect-hosted-peer'
import { PEER_INIT_KIND, PEER_READY_KIND } from '@/workers/peer-page-endpoint'

interface RecordedInit {
  message: { kind: string; secretsPort: MessagePort; apiPort: MessagePort }
  transfer: Transferable[]
}

/** Long enough that a test fails if it waits for the timeout instead of a cancel. */
const SLOW_READY_TIMEOUT_MS = 10_000
const PROMPT_SETTLE_MS = 50
const STILL_PENDING = 'still pending'

async function rejectionWithin(promise: Promise<unknown>, waitMs: number): Promise<string> {
  const outcome = promise.then(
    () => 'resolved',
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  )
  const timeout = new Promise<string>((resolve) => setTimeout(() => resolve(STILL_PENDING), waitMs))
  return Promise.race([outcome, timeout])
}

function fakeChild(options?: { failWith?: string; silent?: boolean }) {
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
        if (options?.silent) return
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

  it('terminate rejects a pending attach at once', async () => {
    const page = new MessageChannel()
    const loading = fakeChild({ silent: true })
    const session = openHostedPeer({
      peer: 'arkade',
      pagePort: page.port1,
      spawn: () => loading.child,
      exposeSecrets: () => {},
      readyTimeoutMs: SLOW_READY_TIMEOUT_MS,
    })

    session.terminate()

    await expect(rejectionWithin(session.ready, PROMPT_SETTLE_MS)).resolves.toBe(
      'Arkade worker failed to start: attach was cancelled',
    )
    expect(loading.wasTerminated()).toBe(true)
  })

  it('reattach rejects the superseded attach at once', async () => {
    const page = new MessageChannel()
    const loading = fakeChild({ silent: true })
    const replacement = fakeChild()
    const spawn = vi
      .fn<() => HostedPeerChild>()
      .mockReturnValueOnce(loading.child)
      .mockReturnValueOnce(replacement.child)
    const session = openHostedPeer({
      peer: 'crypto',
      pagePort: page.port1,
      spawn,
      exposeSecrets: () => {},
      readyTimeoutMs: SLOW_READY_TIMEOUT_MS,
    })

    const reattached = session.reattach()

    await expect(rejectionWithin(session.ready, PROMPT_SETTLE_MS)).resolves.toBe(
      'Crypto worker failed to start: attach was cancelled',
    )
    await expect(reattached).resolves.toBeUndefined()
    expect(loading.wasTerminated()).toBe(true)
    expect(replacement.wasTerminated()).toBe(false)
  })

  it('a superseded attach leaves the newer secrets port for terminate to close', async () => {
    const page = new MessageChannel()
    const loading = fakeChild({ silent: true })
    const replacement = fakeChild()
    const spawn = vi
      .fn<() => HostedPeerChild>()
      .mockReturnValueOnce(loading.child)
      .mockReturnValueOnce(replacement.child)
    const secretsServerPorts: MessagePort[] = []
    const session = openHostedPeer({
      peer: 'lightning',
      pagePort: page.port1,
      spawn,
      exposeSecrets: (port) => {
        secretsServerPorts.push(port)
      },
      readyTimeoutMs: PROMPT_SETTLE_MS,
    })

    const reattached = session.reattach()
    await expect(session.ready).rejects.toThrow('Lightning worker failed to start')
    await reattached
    const closeNewerSecretsPort = vi.spyOn(secretsServerPorts[1], 'close')

    session.terminate()

    expect(closeNewerSecretsPort).toHaveBeenCalled()
  })
})
