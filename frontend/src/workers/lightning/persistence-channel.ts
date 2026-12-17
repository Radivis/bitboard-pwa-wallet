import { createEncryptedSecretsHostChannel } from '@/workers/encrypted-secrets-host-channel'

const lightningSecretsHostChannel = createEncryptedSecretsHostChannel(async () => {
  const { getLightningWorker } = await import('@/workers/lightning/factory')
  return getLightningWorker()
})

export function resetLightningPersistenceChannel(): void {
  lightningSecretsHostChannel.resetEncryptedSecretsHostChannel()
}

/**
 * Registers the main-thread encrypted DB host on the lightning worker.
 * Ciphertext only — no wallet payload decrypt on the main thread.
 */
export function ensureLightningEncryptedSecretsHost(): Promise<void> {
  return lightningSecretsHostChannel.ensureEncryptedSecretsHost()
}
