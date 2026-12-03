import { ensureSchemaAndDataMigrated, getDatabase } from '@/db/database'
import {
  getWalletSecretsEncrypted,
  updateWalletSecretsEncryptedPayloadWithRetry,
} from '@/db/wallet-persistence'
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
  const walletDb = getDatabase()
  const { payload } = await getWalletSecretsEncrypted(walletDb, params.walletId)
  const { persistBumperSegwit0Sidecar } = useCryptoStore.getState()
  const readNextPayload = (encryptedPayload: typeof payload) =>
    persistBumperSegwit0Sidecar({
      encryptedPayload,
      network: params.network,
      changesetJson: params.changesetJson,
      markFullScanDone: params.markFullScanDone,
      lastSuccessfulEsploraSyncAt: params.lastSuccessfulEsploraSyncAt,
    })

  const preview = await readNextPayload(payload)
  if (preview == null) {
    return false
  }

  let persisted = false
  await updateWalletSecretsEncryptedPayloadWithRetry({
    walletDb,
    walletId: params.walletId,
    transform: async (currentPayload) => {
      const nextPayload = await readNextPayload(currentPayload)
      persisted = nextPayload != null
      return nextPayload
    },
  })
  return persisted
}
