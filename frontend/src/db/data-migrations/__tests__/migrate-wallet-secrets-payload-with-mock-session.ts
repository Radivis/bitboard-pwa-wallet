import { getMockEncryptionWorker } from '@/db/__tests__/mock-encryption-worker'
import type { MigrateWalletSecretsPayloadParams } from '@/workers/crypto-api'
import { applyPendingWalletDataMigrationsEncrypted } from '@/workers/wallet-data-migration-payload'

/** Runs the real migration transform with the in-process mock encryption session. */
export function migrateWalletSecretsPayloadWithMockSession(
  toPublicDescriptor: (descriptor: string) => Promise<string>,
  params: MigrateWalletSecretsPayloadParams,
) {
  const encryptionWorker = getMockEncryptionWorker()
  return applyPendingWalletDataMigrationsEncrypted(
    {
      decrypt: (encryptedPayload) => encryptionWorker.decryptData(encryptedPayload),
      encrypt: (plaintext) => encryptionWorker.encryptData(plaintext),
      toPublicDescriptor,
    },
    params,
  )
}
