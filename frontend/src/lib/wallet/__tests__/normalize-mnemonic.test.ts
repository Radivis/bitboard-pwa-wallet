import { describe, expect, it } from 'vitest'
import { normalizeMnemonic } from '@/lib/wallet/normalize-mnemonic'

describe('normalizeMnemonic', () => {
  it('folds letter case and collapses extra spaces', () => {
    expect(normalizeMnemonic('  Abandon   ABANDON about ')).toBe('abandon abandon about')
  })
})
