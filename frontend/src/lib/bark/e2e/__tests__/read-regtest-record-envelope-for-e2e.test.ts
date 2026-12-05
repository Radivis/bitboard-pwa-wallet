import { afterEach, describe, expect, it, vi } from 'vitest'
import { readRegtestRecordEnvelopeForE2e } from '@/lib/bark/e2e/read-regtest-record-envelope-for-e2e'

describe('readRegtestRecordEnvelopeForE2e', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('refuses to read when the e2e flag is off', async () => {
    const readEnvelope = vi.fn()
    await expect(readRegtestRecordEnvelopeForE2e(4, readEnvelope)).rejects.toThrow(
      'Bark regtest is not enabled',
    )
    expect(readEnvelope).not.toHaveBeenCalled()
  })

  it('returns only the regtest envelope when the e2e flag is on', async () => {
    vi.stubEnv('VITE_E2E_BARK_REGTEST', 'true')
    const readEnvelope = vi.fn().mockResolvedValue('regtest-envelope')

    await expect(readRegtestRecordEnvelopeForE2e(4, readEnvelope)).resolves.toBe(
      'regtest-envelope',
    )
    expect(readEnvelope).toHaveBeenCalledWith(4)
  })

  it('throws when the stored envelope is empty', async () => {
    vi.stubEnv('VITE_E2E_BARK_REGTEST', 'true')
    const readEnvelope = vi.fn().mockResolvedValue('  ')

    await expect(readRegtestRecordEnvelopeForE2e(4, readEnvelope)).rejects.toThrow(
      'Bark regtest record envelope is missing after boarding',
    )
  })
})
