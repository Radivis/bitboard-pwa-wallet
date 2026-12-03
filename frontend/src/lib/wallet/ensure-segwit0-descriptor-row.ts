import { ensureSchemaAndDataMigrated, getDatabase } from '@/db/database'
import {
  getWalletSecretsEncrypted,
  updateWalletSecretsEncryptedPayloadWithRetry,
} from '@/db/wallet-persistence'
import type { BitcoinNetwork } from '@/lib/wallet/wallet-domain-types'
import { ensureSecretsChannel } from '@/workers/secrets-channel'
import { useCryptoStore } from '@/stores/cryptoStore'
import type { BumperSegwit0RowView } from '@/workers/crypto-api'

/** Ensure `(network, segwit, 0)` exists without replacing crypto ACTIVE_WALLET. */
export async function ensureSegwit0DescriptorRow(params: {
  walletId: number
  network: BitcoinNetwork
}): Promise<BumperSegwit0RowView> {
  const { walletId, network } = params
  await ensureSchemaAndDataMigrated()
  await ensureSecretsChannel()
  const walletDb = getDatabase()
  const encryptedBlobs = await getWalletSecretsEncrypted(walletDb, walletId)
  const { ensureBumperSegwit0Row } = useCryptoStore.getState()
  let rowView: BumperSegwit0RowView | null = null
  await updateWalletSecretsEncryptedPayloadWithRetry({
    walletDb,
    walletId,
    transform: async (currentPayload) => {
      const patched = await ensureBumperSegwit0Row({
        encryptedPayload: currentPayload,
        encryptedMnemonic: encryptedBlobs.mnemonic,
        network,
      })
      rowView = patched.bumperRow
      return patched.encryptedPayloadToStore
    },
  })
  if (rowView == null) {
    throw new Error('Bumper SegWit v0 row CAS completed without a row')
  }
  return rowView
}
