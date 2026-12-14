import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { verifyEvent, type Event } from 'nostr-tools'
import { describe, expect, it } from 'vitest'
import { classifyProductNotice } from '@/lib/inbox/classify-product-notice'
import { parseNostrTags } from '@/lib/inbox/nostr-tag'
import { DEV_ANNOUNCEMENT_PUBKEY_HEXES } from '@/lib/inbox/product-notice-constants'

const nakPath = `${homedir()}/.local/bin/nak`
const agentSecretPath = `${homedir()}/.config/bitcoin-codex/dev-announcement-keys/agent-1.nsec`
const nakCanSign = existsSync(nakPath) && existsSync(agentSecretPath)

describe('nak dev announcement key', () => {
  it.skipIf(!nakCanSign)('signs a security-test note the dev allowlist accepts', () => {
    const secret = readFileSync(agentSecretPath, 'utf8').trim()
    const signed = spawnSync(
      nakPath,
      [
        'event',
        '--content',
        'Bitcoin Codex agent inbox check.',
        '--tag',
        't=bitcoin-codex-security-test',
        '--created-at',
        '1700000000',
      ],
      {
        env: { ...process.env, NOSTR_SECRET_KEY: secret },
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    )

    expect(signed.status, signed.stderr).toBe(0)
    const event = JSON.parse(signed.stdout) as Event
    expect(event.pubkey).toBe(DEV_ANNOUNCEMENT_PUBKEY_HEXES[1])
    expect(verifyEvent(event)).toBe(true)
    expect(
      classifyProductNotice(parseNostrTags(event.tags), {
        security: 'bitcoin-codex-security-test',
        announcement: 'bitcoin-codex-announcement-test',
      }),
    ).toBe('security')
  })
})
