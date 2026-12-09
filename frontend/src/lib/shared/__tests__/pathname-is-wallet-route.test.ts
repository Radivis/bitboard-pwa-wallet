import { describe, it, expect } from 'vitest'
import { pathnameIsWalletRoute, pathnameIsWalletSetupRoute } from '@/lib/shared/pathname-is-wallet-route'

describe('pathnameIsWalletRoute', () => {
  it('returns true for wallet dashboard paths', () => {
    expect(pathnameIsWalletRoute('/wallet')).toBe(true)
    expect(pathnameIsWalletRoute('/wallet/send')).toBe(true)
    expect(pathnameIsWalletRoute('/wallet/wallets')).toBe(true)
  })

  it('returns false for non-wallet paths', () => {
    expect(pathnameIsWalletRoute('/')).toBe(false)
    expect(pathnameIsWalletRoute('/guides')).toBe(false)
    expect(pathnameIsWalletRoute('/guides/introduction')).toBe(false)
    expect(pathnameIsWalletRoute('/settings')).toBe(false)
    expect(pathnameIsWalletRoute('/settings/security')).toBe(false)
    expect(pathnameIsWalletRoute('/lab')).toBe(false)
    expect(pathnameIsWalletRoute('/lab/blocks')).toBe(false)
    expect(pathnameIsWalletRoute('/library')).toBe(false)
    expect(pathnameIsWalletRoute('/wallet/setup')).toBe(false)
    expect(pathnameIsWalletRoute('/wallet/setup/create')).toBe(false)
    expect(pathnameIsWalletRoute('/privacy')).toBe(false)
  })

  it('treats wallet setup as its own flow', () => {
    expect(pathnameIsWalletSetupRoute('/wallet/setup')).toBe(true)
    expect(pathnameIsWalletSetupRoute('/wallet/setup/create')).toBe(true)
    expect(pathnameIsWalletSetupRoute('/wallet/setup/import')).toBe(true)
    expect(pathnameIsWalletSetupRoute('/wallet')).toBe(false)
    expect(pathnameIsWalletSetupRoute('/wallet/send')).toBe(false)
  })
})
