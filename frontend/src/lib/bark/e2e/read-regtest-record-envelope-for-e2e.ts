import { isE2eBarkRegtestControlEnabled } from '@/lib/bark/e2e/bark-regtest-env'

/**
 * Returns the stored regtest Bark record envelope.
 * Refuses to run outside the dev e2e flag, and never returns the rest of the payload.
 */
export async function readRegtestRecordEnvelopeForE2e(
  walletId: number,
  readEnvelope: (walletId: number) => Promise<string>,
): Promise<string> {
  if (!isE2eBarkRegtestControlEnabled()) {
    throw new Error('Bark regtest is not enabled')
  }
  const recordEnvelope = await readEnvelope(walletId)
  if (recordEnvelope.trim() === '') {
    throw new Error('Bark regtest record envelope is missing after boarding')
  }
  return recordEnvelope
}
