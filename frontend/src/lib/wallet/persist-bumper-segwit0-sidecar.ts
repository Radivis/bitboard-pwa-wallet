import { ensureSchemaAndDataMigrated, getDatabase } from '@/db/database'
import { updateWalletSecretsEncryptedPayloadWithRetry } from '@/db/wallet-persistence'
import { shouldPersistBumperSegwit0Sidecar } from '@/lib/wallet/bumper-segwit0-policy'
import type { BitcoinNetwork } from '@/lib/wallet/wallet-domain-types'
import { ensureSecretsChannel } from '@/workers/secrets-channel'
import { useCryptoStore } from '@/stores/cryptoStore'

export async function persistBumperSegwit0SidecarIfAllowed(params: {
  walletId: number
  network: BitcoinNetwork
  changesetJson: string
  markFullScanDone: boolean
  lastSuccessfulEsploraSyncAt?: string
  loadedAddressType: string | null
  loadedAccountId: number | null
}): Promise<boolean> {
  if (
    !shouldPersistBumperSegwit0Sidecar({
      loadedAddressType: params.loadedAddressType,
      loadedAccountId: params.loadedAccountId,
    })
  ) {
    return false
  }

  await ensureSchemaAndDataMigrated()
  await ensureSecretsChannel()
  const { persistBumperSegwit0Sidecar } = useCryptoStore.getState()
  let persisted = false
  await updateWalletSecretsEncryptedPayloadWithRetry({
    walletDb: getDatabase(),
    walletId: params.walletId,
    transform: async (currentPayload) => {
      const patched = await persistBumperSegwit0Sidecar({
        encryptedPayload: currentPayload,
        network: params.network,
        changesetJson: params.changesetJson,
        markFullScanDone: params.markFullScanDone,
        lastSuccessfulEsploraSyncAt: params.lastSuccessfulEsploraSyncAt,
      })
      persisted = patched.encryptedPayloadToStore != null
      return patched.encryptedPayloadToStore
    },
  })
  return persisted
}
