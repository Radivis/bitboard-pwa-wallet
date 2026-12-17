import { describe, expect, it } from 'vitest'
import {
  BITCOIN_CODEX_APP_HOSTNAME,
  parseMoveToBitcoinCodexGuideStep,
  showMoveToBitcoinCodexGuide,
} from '@/pages/guides/move-to-bitcoin-codex-guide'

describe('showMoveToBitcoinCodexGuide', () => {
  it('hides the guide button only on the new app host', () => {
    expect(showMoveToBitcoinCodexGuide(BITCOIN_CODEX_APP_HOSTNAME)).toBe(false)
    expect(showMoveToBitcoinCodexGuide('bitcoin-codex.com')).toBe(true)
    expect(showMoveToBitcoinCodexGuide('www.bitcoin-codex.com')).toBe(true)
    expect(showMoveToBitcoinCodexGuide('app.bitboard-wallet.com')).toBe(true)
    expect(showMoveToBitcoinCodexGuide('localhost')).toBe(true)
  })
})

describe('parseMoveToBitcoinCodexGuideStep', () => {
  it('accepts only steps 1 through 4', () => {
    expect(parseMoveToBitcoinCodexGuideStep('1')).toBe(1)
    expect(parseMoveToBitcoinCodexGuideStep('4')).toBe(4)
    expect(parseMoveToBitcoinCodexGuideStep('5')).toBeNull()
    expect(parseMoveToBitcoinCodexGuideStep('01')).toBeNull()
    expect(parseMoveToBitcoinCodexGuideStep('nope')).toBeNull()
  })
})
