import { getDatabase } from '@/db/database'
import { isE2eBarkRegtestControlEnabled } from '@/lib/bark/e2e/bark-regtest-env'
import { revealWalletMnemonic } from '@/lib/wallet/reveal-wallet-mnemonic'
import { useWalletStore } from '@/stores/walletStore'
import { getBarkWorker } from '@/workers/bark-factory'

export {
  BARK_REGTEST_ESPLORA_URL,
  BARK_REGTEST_SERVER_URL,
  isE2eBarkRegtestControlEnabled,
} from '@/lib/bark/e2e/bark-regtest-env'

export type BarkBoardedFixture = {
  mnemonic: string
  recordEnvelope: string
}

/**
 * Mnemonic and Bark record envelope after a board flush.
 * Rust phase 1 does not load this file; the export proves the record envelope round-trip.
 * The dev flag is checked before the supplied test password is used to reveal the mnemonic.
 * The bark worker returns only the regtest envelope.
 */
export async function exportBoardedBarkFixtureForE2e(password: string): Promise<BarkBoardedFixture> {
  if (!isE2eBarkRegtestControlEnabled()) {
    throw new Error('Bark regtest is not enabled')
  }

  const walletId = useWalletStore.getState().activeWalletId
  const networkMode = useWalletStore.getState().networkMode
  if (walletId == null || networkMode !== 'regtest') {
    throw new Error('Wallet must be unlocked on regtest to export a Bark fixture')
  }

  const mnemonic = await revealWalletMnemonic({ walletDb: getDatabase(), walletId, password })
  const recordEnvelope = await getBarkWorker().readRegtestRecordEnvelopeForE2e(walletId)
  return { mnemonic, recordEnvelope }
}

export function ensureE2eBarkRegtestControl(): void {
  if (!isE2eBarkRegtestControlEnabled() || typeof window === 'undefined') {
    return
  }
  if (window.__e2eExportBoardedBarkFixture != null) {
    return
  }
  window.__e2eExportBoardedBarkFixture = exportBoardedBarkFixtureForE2e
}
