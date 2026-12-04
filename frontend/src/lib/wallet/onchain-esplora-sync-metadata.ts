import { ensureSchemaAndDataMigrated, getDatabase } from '@/db/database'
import {
  getWalletSecretsEncrypted,
  updateWalletSecretsEncryptedPayloadWithRetry,
} from '@/db/wallet-persistence'
import type { AddressType, BitcoinNetwork } from '@/workers/crypto-types'
import { ensureSecretsChannel } from '@/workers/secrets-channel'
import { useCryptoStore } from '@/stores/cryptoStore'

export { applyLastSuccessfulEsploraSyncAtToPayload } from '@/lib/wallet/esplora-sync-timestamp-patch'

export function descriptorWalletKey(params: {
  network: BitcoinNetwork
  addressType: AddressType
  accountId: number
}): string {
  return `${params.network}:${params.addressType}:${params.accountId}`
}

/**
 * Persist only `lastSuccessfulEsploraSyncAt` without updating the changeset.
 * The crypto worker patches that field. This function sends the wallet id, the
 * descriptor triple, and the timestamp. Prefer
 * {@link persistPostEsploraSyncDescriptorWalletState} in `wallet-utils.ts`
 * after Esplora sync so changeset and timestamp are written together.
 */
export async function persistLastSuccessfulEsploraSyncAt(params: {
  walletId: number
  network: BitcoinNetwork
  addressType: AddressType
  accountId: number
  syncedAtIso: string
}): Promise<void> {
  const { walletId, network, addressType, accountId, syncedAtIso } = params
  await ensureSchemaAndDataMigrated()
  await ensureSecretsChannel()
  const { patchLastSuccessfulEsploraSyncAt } = useCryptoStore.getState()
  await updateWalletSecretsEncryptedPayloadWithRetry({
    walletDb: getDatabase(),
    walletId,
    transform: (payload) =>
      patchLastSuccessfulEsploraSyncAt({
        encryptedPayload: payload,
        network,
        addressType,
        accountId,
        syncedAtIso,
      }),
  })
}

/**
 * Load persisted Esplora sync timestamp for one descriptor wallet.
 * Decrypt and payload parse run in the crypto worker; the main thread receives
 * only the ISO string (or undefined).
 */
export async function loadLastSuccessfulEsploraSyncAtForDescriptorWallet(params: {
  walletId: number
  network: BitcoinNetwork
  addressType: AddressType
  accountId: number
}): Promise<string | undefined> {
  const { walletId, network, addressType, accountId } = params
  await ensureSchemaAndDataMigrated()
  await ensureSecretsChannel()
  const encryptedBlobs = await getWalletSecretsEncrypted(getDatabase(), walletId)
  const { readLastSuccessfulEsploraSyncAtForDescriptorWallet } = useCryptoStore.getState()
  return readLastSuccessfulEsploraSyncAtForDescriptorWallet({
    encryptedPayload: encryptedBlobs.payload,
    network,
    addressType,
    accountId,
  })
}
