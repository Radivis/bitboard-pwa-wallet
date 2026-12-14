// @vitest-environment node
import { createHash } from 'node:crypto'
import { createServer, type Server, type Socket } from 'node:http'
import { finalizeEvent, generateSecretKey, type Event } from 'nostr-tools'
import { afterEach, describe, expect, it } from 'vitest'
import { KIND1_PAGE_LIMIT } from '@/lib/inbox/product-notice-constants'
import { queryProductNoticeRelays } from '@/lib/inbox/product-notice-query'

const WEBSOCKET_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'
/** Lets the forged copy arrive before the genuine notice. */
const HONEST_RELAY_DELAY_MS = 300

type LocalRelay = {
  url: string
  close: () => Promise<void>
}

type ScriptedRelay = {
  events: Event[]
  delayMs: number
}

const openRelays: LocalRelay[] = []

afterEach(async () => {
  const relays = openRelays.splice(0)
  await Promise.all(relays.map((relay) => relay.close()))
})

describe('queryProductNoticeRelays', () => {
  it('a forged copy from one relay does not hide the genuine notice from another', async () => {
    const genuineNotice = signedSecurityNotice('Update now: critical vulnerability.')
    const forgedCopy = { ...genuineNotice, sig: '00'.repeat(64) }
    const maliciousRelay = await startScriptedRelay({ events: [forgedCopy], delayMs: 0 })
    const honestRelay = await startScriptedRelay({
      events: [genuineNotice],
      delayMs: HONEST_RELAY_DELAY_MS,
    })

    const result = await queryProductNoticeRelays(securityFilter(genuineNotice.pubkey), [
      maliciousRelay.url,
      honestRelay.url,
    ])

    expect(result.status).toBe('ok')
    expect(result.status === 'ok' ? result.events.map((event) => event.sig) : []).toEqual([
      genuineNotice.sig,
    ])
  })

  it('keeps a single copy when two relays return the same notice', async () => {
    const genuineNotice = signedSecurityNotice('Same notice on two relays.')
    const firstRelay = await startScriptedRelay({ events: [genuineNotice], delayMs: 0 })
    const secondRelay = await startScriptedRelay({ events: [genuineNotice], delayMs: 0 })

    const result = await queryProductNoticeRelays(securityFilter(genuineNotice.pubkey), [
      firstRelay.url,
      secondRelay.url,
    ])

    expect(result.status).toBe('ok')
    expect(result.status === 'ok' ? result.events.map((event) => event.id) : []).toEqual([
      genuineNotice.id,
    ])
  })

  it('returns notices from the relays that answered when another relay refuses the connection', async () => {
    const genuineNotice = signedSecurityNotice('Still delivered.')
    const honestRelay = await startScriptedRelay({ events: [genuineNotice], delayMs: 0 })
    const refusingRelay = await startRefusingRelay()

    const result = await queryProductNoticeRelays(securityFilter(genuineNotice.pubkey), [
      refusingRelay.url,
      honestRelay.url,
    ])

    expect(result.status).toBe('ok')
    expect(result.status === 'ok' ? result.events.map((event) => event.id) : []).toEqual([
      genuineNotice.id,
    ])
  })

  it('a relay past the signature cap does not hide the genuine notice from another relay', async () => {
    const genuineNotice = signedSecurityNotice('Still delivered after a flood.')
    const junkEvents = Array.from({ length: KIND1_PAGE_LIMIT + 1 }, (_, index) =>
      junkSecurityNotice(genuineNotice.pubkey, index),
    )
    const floodingRelay = await startScriptedRelay({ events: junkEvents, delayMs: 0 })
    const honestRelay = await startScriptedRelay({
      events: [genuineNotice],
      delayMs: HONEST_RELAY_DELAY_MS,
    })

    const result = await queryProductNoticeRelays(securityFilter(genuineNotice.pubkey), [
      floodingRelay.url,
      honestRelay.url,
    ])

    expect(result.status).toBe('ok')
    expect(result.status === 'ok' ? result.events.map((event) => event.sig) : []).toEqual([
      genuineNotice.sig,
    ])
  })

  it('fails the query when every relay refuses the connection', async () => {
    const firstRelay = await startRefusingRelay()
    const secondRelay = await startRefusingRelay()

    const result = await queryProductNoticeRelays(securityFilter('ab'.repeat(32)), [
      firstRelay.url,
      secondRelay.url,
    ])

    expect(result).toEqual({ status: 'failed' })
  })
})

function junkSecurityNotice(pubkey: string, index: number): Event {
  return {
    id: index.toString(16).padStart(64, '0'),
    pubkey,
    created_at: 1_700_000_000,
    kind: 1,
    tags: [['t', 'bitcoin-codex-security']],
    content: `junk ${index}`,
    sig: '00'.repeat(64),
  }
}

function signedSecurityNotice(content: string): Event {
  return finalizeEvent(
    {
      kind: 1,
      created_at: 1_700_000_000,
      tags: [['t', 'bitcoin-codex-security']],
      content,
    },
    generateSecretKey(),
  )
}

function securityFilter(pubkey: string) {
  return {
    kinds: [1],
    authors: [pubkey],
    '#t': ['bitcoin-codex-security'],
  }
}

async function startScriptedRelay(script: ScriptedRelay): Promise<LocalRelay> {
  const server = createServer()
  server.on('upgrade', (request, socket) => {
    acceptWebSocket(request.headers['sec-websocket-key'], socket)
    let pending = Buffer.alloc(0)
    socket.on('data', (chunk: Buffer) => {
      pending = Buffer.concat([pending, chunk])
      const { texts, rest } = readClientTextFrames(pending)
      pending = rest
      for (const text of texts) {
        replyToReq(socket, text, script)
      }
    })
    socket.on('error', () => undefined)
  })
  return track(await listenOnLoopback(server))
}

async function startRefusingRelay(): Promise<LocalRelay> {
  const server = createServer((_request, response) => {
    response.writeHead(404)
    response.end()
  })
  return track(await listenOnLoopback(server))
}

function track(relay: LocalRelay): LocalRelay {
  openRelays.push(relay)
  return relay
}

function replyToReq(socket: Socket, text: string, script: ScriptedRelay): void {
  const message: unknown = JSON.parse(text)
  if (!Array.isArray(message) || message[0] !== 'REQ') return
  const subscriptionId = String(message[1])
  setTimeout(() => {
    for (const event of script.events) {
      socket.write(encodeServerTextFrame(JSON.stringify(['EVENT', subscriptionId, event])))
    }
    socket.write(encodeServerTextFrame(JSON.stringify(['EOSE', subscriptionId])))
  }, script.delayMs)
}

function acceptWebSocket(clientKey: string | string[] | undefined, socket: Socket): void {
  const accept = createHash('sha1')
    .update(String(clientKey) + WEBSOCKET_GUID)
    .digest('base64')
  socket.write(
    `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
  )
}

function listenOnLoopback(server: Server): Promise<LocalRelay> {
  const sockets = new Set<Socket>()
  server.on('connection', (socket) => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (address == null || typeof address === 'string') {
        reject(new Error('relay did not bind a port'))
        return
      }
      resolve({
        url: `ws://127.0.0.1:${address.port}`,
        close: () =>
          new Promise((done) => {
            for (const socket of sockets) socket.destroy()
            server.close(() => done())
          }),
      })
    })
  })
}

function encodeServerTextFrame(text: string): Buffer {
  const payload = Buffer.from(text)
  const header =
    payload.length < 126
      ? Buffer.from([0x81, payload.length])
      : Buffer.from([0x81, 126, payload.length >> 8, payload.length & 0xff])
  return Buffer.concat([header, payload])
}

function readClientTextFrames(buffer: Buffer): { texts: string[]; rest: Buffer } {
  const texts: string[] = []
  let offset = 0
  while (offset + 2 <= buffer.length) {
    const frame = nextClientFrame(buffer, offset)
    if (frame == null) break
    if (frame.opcode === 1) texts.push(frame.text)
    offset = frame.nextOffset
  }
  return { texts, rest: buffer.subarray(offset) }
}

function nextClientFrame(
  buffer: Buffer,
  offset: number,
): { opcode: number; text: string; nextOffset: number } | null {
  const opcode = buffer[offset] & 0x0f
  const masked = (buffer[offset + 1] & 0x80) !== 0
  const lengthMarker = buffer[offset + 1] & 0x7f
  // 8-byte lengths are not used by these REQ frames.
  if (lengthMarker === 127) return null
  let payloadLength = lengthMarker
  let headerLength = 2
  if (lengthMarker === 126) {
    if (offset + 4 > buffer.length) return null
    payloadLength = buffer.readUInt16BE(offset + 2)
    headerLength = 4
  }
  const maskLength = masked ? 4 : 0
  const frameLength = headerLength + maskLength + payloadLength
  if (offset + frameLength > buffer.length) return null
  const mask = buffer.subarray(offset + headerLength, offset + headerLength + maskLength)
  const payload = buffer.subarray(offset + headerLength + maskLength, offset + frameLength)
  const decoded = Buffer.alloc(payload.length)
  for (let index = 0; index < payload.length; index += 1) {
    const maskByte = mask.length === 0 ? 0 : mask[index % mask.length]
    decoded[index] = payload[index] ^ maskByte
  }
  return { opcode, text: decoded.toString(), nextOffset: offset + frameLength }
}
