import { describe, expect, it, vi } from 'vitest'
import {
  awaitHostedPeerReady,
  openHostedPeer,
  type HostedPeerChild,
} from '@/workers/connect-hosted-peer'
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

function closeSpiesForExposedPorts(): {
  exposeSecrets: (port: MessagePort) => void
  closeSpies: ReturnType<typeof vi.fn>[]
} {
  const closeSpies: ReturnType<typeof vi.fn>[] = []
  return {
    exposeSecrets: (port) => {
      closeSpies.push(vi.spyOn(port, 'close') as unknown as ReturnType<typeof vi.fn>)
    },
    closeSpies,
  }
}

describe('openHostedPeer', () => {
  it('hands the page port to the child as its API port and keeps the secrets server end', async () => {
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
    // Identity checks: a MessagePort diff overflows Vitest's formatter.
    expect(init.message.apiPort === page.port1).toBe(true)
    expect(init.transfer).toHaveLength(2)
    expect(init.transfer[0] === init.message.secretsPort).toBe(true)
    expect(init.transfer[1] === page.port1).toBe(true)
    expect(secretsPorts).toHaveLength(1)
    expect(secretsPorts[0] === page.port1).toBe(false)
    expect(secretsPorts[0] === init.message.secretsPort).toBe(false)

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

  it('a cancel message rejects a pending attach without waiting out the ready timeout', async () => {
    const page = new MessageChannel()
    const cancel = new MessageChannel()
    const loading = fakeChild({ silent: true })
    const session = openHostedPeer({
      peer: 'crypto',
      pagePort: page.port1,
      spawn: () => loading.child,
      exposeSecrets: () => {},
      readyTimeoutMs: SLOW_READY_TIMEOUT_MS,
    })

    const pending = awaitHostedPeerReady({ session, cancelPort: cancel.port1 })
    cancel.port2.postMessage('hosted-peer-attach-cancel')

    await expect(rejectionWithin(pending, PROMPT_SETTLE_MS)).resolves.toBe(
      'Crypto worker failed to start: attach was cancelled',
    )
    expect(loading.wasTerminated()).toBe(true)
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

  it('a child that fails to load is terminated and its secrets server port is closed', async () => {
    const page = new MessageChannel()
    const broken = fakeChild({ failWith: 'boot failed' })
    const { exposeSecrets, closeSpies } = closeSpiesForExposedPorts()
    const session = openHostedPeer({
      peer: 'bark',
      pagePort: page.port1,
      spawn: () => broken.child,
      exposeSecrets,
    })

    await expect(session.ready).rejects.toThrow('Bark worker failed to start: boot failed')
    expect(broken.wasTerminated()).toBe(true)
    expect(closeSpies[0]).toHaveBeenCalled()
  })

  it('terminate after ready stops the child and closes the secrets server port', async () => {
    const page = new MessageChannel()
    const running = fakeChild()
    const { exposeSecrets, closeSpies } = closeSpiesForExposedPorts()
    const session = openHostedPeer({
      peer: 'lightning',
      pagePort: page.port1,
      spawn: () => running.child,
      exposeSecrets,
    })
    await session.ready

    session.terminate()

    expect(running.wasTerminated()).toBe(true)
    expect(closeSpies[0]).toHaveBeenCalled()
  })
})
