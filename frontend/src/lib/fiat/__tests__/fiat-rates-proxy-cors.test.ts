import { describe, expect, it } from 'vitest'
import { fiatRatesProxyCorsAllowedOrigin } from '@/lib/fiat/fiat-rates-proxy-cors'

describe('fiatRatesProxyCorsAllowedOrigin', () => {
  it('allows production origins', () => {
    expect(fiatRatesProxyCorsAllowedOrigin('https://bitboard-wallet.com')).toBe(
      'https://bitboard-wallet.com',
    )
    expect(fiatRatesProxyCorsAllowedOrigin('https://bitcoin-codex.com')).toBe(
      'https://bitcoin-codex.com',
    )
    expect(fiatRatesProxyCorsAllowedOrigin('https://app.bitboard-wallet.com')).toBe(
      'https://app.bitboard-wallet.com',
    )
    expect(fiatRatesProxyCorsAllowedOrigin('https://app.bitcoin-codex.com')).toBe(
      'https://app.bitcoin-codex.com',
    )
  })

  it('allows the stable preview aliases', () => {
    expect(
      fiatRatesProxyCorsAllowedOrigin('https://bitcoin-codex-preview.vercel.app'),
    ).toBe('https://bitcoin-codex-preview.vercel.app')
    expect(
      fiatRatesProxyCorsAllowedOrigin('https://bitboard-preview.vercel.app'),
    ).toBe('https://bitboard-preview.vercel.app')
  })

  it('allows Radivis Vercel preview host shapes', () => {
    expect(
      fiatRatesProxyCorsAllowedOrigin(
        'https://bitcoin-codex-m4a0c8ptp-radivis-projects.vercel.app',
      ),
    ).toBe('https://bitcoin-codex-m4a0c8ptp-radivis-projects.vercel.app')
    expect(
      fiatRatesProxyCorsAllowedOrigin(
        'https://bitboard-pwa-wallet-m4a0c8ptp-radivis-projects.vercel.app',
      ),
    ).toBe('https://bitboard-pwa-wallet-m4a0c8ptp-radivis-projects.vercel.app')
  })

  it('rejects other origins', () => {
    expect(fiatRatesProxyCorsAllowedOrigin('https://evil.example')).toBeNull()
    expect(
      fiatRatesProxyCorsAllowedOrigin(
        'https://not-bitcoin-codex-m4a0c8ptp-radivis-projects.vercel.app',
      ),
    ).toBeNull()
    expect(
      fiatRatesProxyCorsAllowedOrigin(
        'https://bitcoin-codex-m4a0c8ptp-other-team.vercel.app',
      ),
    ).toBeNull()
  })

  it('returns null for missing origin', () => {
    expect(fiatRatesProxyCorsAllowedOrigin(undefined)).toBeNull()
    expect(fiatRatesProxyCorsAllowedOrigin('')).toBeNull()
  })
})
