import { describe, expect, it } from 'vitest'
import { securityNoticesEnabledByDefault } from '@/lib/inbox/security-notices-default'

describe('securityNoticesEnabledByDefault', () => {
  it('stays on for a normal dev or production session', () => {
    expect(securityNoticesEnabledByDefault({ DEV: true })).toBe(true)
    expect(securityNoticesEnabledByDefault({ DEV: false })).toBe(true)
    expect(
      securityNoticesEnabledByDefault({ DEV: false, VITE_E2E_SECURITY_NOTICES: 'false' }),
    ).toBe(true)
  })

  it('stays off when the Playwright dev server asks for that', () => {
    expect(
      securityNoticesEnabledByDefault({ DEV: true, VITE_E2E_SECURITY_NOTICES: 'false' }),
    ).toBe(false)
  })
})