import type { Remote } from 'comlink'
import { rejectOnLightningWorkerTermination } from '@/lib/lightning/lightning-rpc-inflight'
import type { LightningService } from '@/workers/lightning/api'

/**
 * Starts the lightning worker and connects it to the encryption worker and the
 * ciphertext DB host before any Lightning payload or NWC call.
 */
export async function ensureLightningWorkerReady(): Promise<void> {
  const { getLightningWorker } = await import('@/workers/lightning/factory')
  getLightningWorker()
  const { ensureLightningWorkerSecretsChannel } = await import('@/workers/secrets-channel')
  const { ensureLightningEncryptedSecretsHost } = await import(
    '@/workers/lightning/persistence-channel'
  )
  const { ensureLightningE2eMockHost } = await import('@/workers/lightning/e2e-mock-channel')
  await ensureLightningWorkerSecretsChannel()
  await ensureLightningEncryptedSecretsHost()
  await ensureLightningE2eMockHost()
}

/** Lightning worker after secrets, ciphertext, and the dev mock host are connected. */
export async function getReadyLightningWorker(): Promise<Remote<LightningService>> {
  await ensureLightningWorkerReady()
  const { getLightningWorker } = await import('@/workers/lightning/factory')
  return getLightningWorker()
}

/**
 * Runs `call` on the ready lightning worker. Rejects with
 * `LightningWorkerTerminatedError` if the worker is terminated first.
 */
export function callReadyLightningWorker<T>(
  call: (worker: Remote<LightningService>) => Promise<T>,
): Promise<T> {
  return rejectOnLightningWorkerTermination(
    (async () => {
      const worker = await getReadyLightningWorker()
      return call(worker)
    })(),
  )
}
