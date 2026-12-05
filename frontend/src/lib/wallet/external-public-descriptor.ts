import { ensureSchemaAndDataMigrated, getDatabase } from '@/db/database'
import { getWalletSecretsEncrypted } from '@/db/wallet-persistence'
import { useCryptoStore } from '@/stores/cryptoStore'
import type { AddressType, BitcoinNetwork } from '@/workers/crypto-types'
import { ensureSecretsChannel } from '@/workers/secrets-channel'

/**
 * Load the public external descriptor (xpub with key origin) for one descriptor wallet.
 * The stored descriptor holds the root private key, so decrypt and conversion run in the
 * crypto worker; the main thread receives only the public form (or undefined).
 */
export async function loadExternalPublicDescriptorForDescriptorWallet(params: {
  walletId: number
  network: BitcoinNetwork
  addressType: AddressType
  accountId: number
}): Promise<string | undefined> {
  const { walletId, network, addressType, accountId } = params
  await ensureSchemaAndDataMigrated()
  await ensureSecretsChannel()
  const encryptedBlobs = await getWalletSecretsEncrypted(getDatabase(), walletId)
  const { readExternalPublicDescriptorForDescriptorWallet } = useCryptoStore.getState()
  return readExternalPublicDescriptorForDescriptorWallet({
    encryptedPayload: encryptedBlobs.payload,
    network,
    addressType,
    accountId,
  })
}
