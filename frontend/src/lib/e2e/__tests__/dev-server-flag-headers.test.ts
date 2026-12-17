import { describe, expect, it } from 'vitest'
import {
  E2E_ARKADE_REGTEST_RESPONSE_HEADER,
  E2E_BARK_REGTEST_RESPONSE_HEADER,
  E2E_SECURITY_NOTICES_DISABLED_RESPONSE_HEADER,
  devServerFlagResponseHeaders,
  missingDevServerFlagNames,
  requiredDevServerFlagsFromEnv,
} from '@/lib/e2e/dev-server-flag-headers'

function headersFrom(entries: Record<string, string>): { get(name: string): string | null } {
  const normalized = new Map(
    Object.entries(entries).map(([name, value]) => [name.toLowerCase(), value]),
  )
  return {
    get(name: string) {
      return normalized.get(name.toLowerCase()) ?? null
    },
  }
}

describe('dev server flag headers', () => {
  it('advertises that the Playwright dev server starts with security notices off', () => {
    const env = { VITE_E2E_SECURITY_NOTICES: 'false' }
    expect(devServerFlagResponseHeaders(env)).toEqual({
      [E2E_SECURITY_NOTICES_DISABLED_RESPONSE_HEADER]: 'true',
    })
    expect(missingDevServerFlagNames(headersFrom({}), requiredDevServerFlagsFromEnv(env))).toEqual([
      'VITE_E2E_SECURITY_NOTICES=false',
    ])
  })

  it('asks for no flags when the test run is a plain dev server', () => {
    expect(requiredDevServerFlagsFromEnv({})).toEqual([])
    expect(devServerFlagResponseHeaders({})).toEqual({})
  })

  it('advertises the arkade regtest flag the Vite bundle was built with', () => {
    expect(devServerFlagResponseHeaders({ VITE_E2E_ARKADE_REGTEST: 'true' })).toEqual({
      [E2E_ARKADE_REGTEST_RESPONSE_HEADER]: 'true',
    })
  })

  it('names a reused server that was started without the arkade regtest flag', () => {
    const required = requiredDevServerFlagsFromEnv({ VITE_E2E_ARKADE_REGTEST: 'true' })
    expect(missingDevServerFlagNames(headersFrom({}), required)).toEqual([
      'VITE_E2E_ARKADE_REGTEST',
    ])
  })

  it('accepts a server that was started with both regtest flags', () => {
    const env = { VITE_E2E_ARKADE_REGTEST: 'true', VITE_E2E_BARK_REGTEST: 'true' }
    const required = requiredDevServerFlagsFromEnv(env)
    expect(
      missingDevServerFlagNames(
        headersFrom({
          [E2E_ARKADE_REGTEST_RESPONSE_HEADER]: 'true',
          [E2E_BARK_REGTEST_RESPONSE_HEADER]: 'true',
        }),
        required,
      ),
    ).toEqual([])
  })
})
