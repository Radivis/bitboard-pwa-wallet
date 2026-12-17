import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const revealWalletMnemonic = vi.hoisted(() => vi.fn())
const readRegtestRecordEnvelopeForE2e = vi.hoisted(() => vi.fn())
const walletState = vi.hoisted(() => ({
  activeWalletId: 7 as number | null,
  networkMode: 'regtest' as string,
}))

vi.mock('@/db/database', () => ({
  getDatabase: () => ({ name: 'test-db' }),
}))

vi.mock('@/stores/walletStore', () => ({
  useWalletStore: {
    getState: () => walletState,
  },
}))

vi.mock('@/lib/wallet/reveal-wallet-mnemonic', () => ({
  revealWalletMnemonic: (...args: unknown[]) => revealWalletMnemonic(...args),
}))

vi.mock('@/workers/bark-factory', () => ({
  getBarkWorker: () => ({
    readRegtestRecordEnvelopeForE2e: (...args: unknown[]) =>
      readRegtestRecordEnvelopeForE2e(...args),
  }),
}))

import { exportBoardedBarkFixtureForE2e } from '@/lib/bark/e2e/e2e-bark-regtest-control'

const MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'
const FIXTURE_PASSWORD = 'bark-regtest-app-password'

describe('exportBoardedBarkFixtureForE2e', () => {
  beforeEach(() => {
    revealWalletMnemonic.mockReset()
    readRegtestRecordEnvelopeForE2e.mockReset()
    walletState.activeWalletId = 7
    walletState.networkMode = 'regtest'
    vi.stubEnv('VITE_E2E_BARK_REGTEST', 'true')
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('forwards the supplied test password and returns the phrase and regtest envelope', async () => {
    revealWalletMnemonic.mockResolvedValue(MNEMONIC)
    readRegtestRecordEnvelopeForE2e.mockResolvedValue('regtest-envelope')

    await expect(exportBoardedBarkFixtureForE2e(FIXTURE_PASSWORD)).resolves.toEqual({
      mnemonic: MNEMONIC,
      recordEnvelope: 'regtest-envelope',
    })
    expect(revealWalletMnemonic).toHaveBeenCalledWith({
      walletDb: { name: 'test-db' },
      walletId: 7,
      password: FIXTURE_PASSWORD,
    })
    expect(readRegtestRecordEnvelopeForE2e).toHaveBeenCalledWith(7)
  })

  it('refuses when the wallet is not on regtest', async () => {
    walletState.networkMode = 'signet'
    await expect(exportBoardedBarkFixtureForE2e(FIXTURE_PASSWORD)).rejects.toThrow(
      'Wallet must be unlocked on regtest to export a Bark fixture',
    )
    expect(revealWalletMnemonic).not.toHaveBeenCalled()
    expect(readRegtestRecordEnvelopeForE2e).not.toHaveBeenCalled()
  })

  it('refuses before decrypting when the e2e flag is off', async () => {
    vi.stubEnv('VITE_E2E_BARK_REGTEST', 'false')
    revealWalletMnemonic.mockResolvedValue(MNEMONIC)
    readRegtestRecordEnvelopeForE2e.mockResolvedValue('regtest-envelope')

    await expect(exportBoardedBarkFixtureForE2e(FIXTURE_PASSWORD)).rejects.toThrow(
      'Bark regtest is not enabled',
    )
    expect(revealWalletMnemonic).not.toHaveBeenCalled()
    expect(readRegtestRecordEnvelopeForE2e).not.toHaveBeenCalled()
  })
})
