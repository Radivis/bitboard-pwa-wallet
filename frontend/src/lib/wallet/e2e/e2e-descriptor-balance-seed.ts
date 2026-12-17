import { ensureSchemaAndDataMigrated, getDatabase } from '@/db/database'
import { getWalletSecretsEncrypted } from '@/db/wallet-persistence'
import { awaitInFlightWalletSecretsWrites } from '@/db/wallet-secrets-write-tracker'
import {
  persistDescriptorWalletRowIfMissing,
  updateDescriptorWalletChangeset,
} from '@/lib/wallet/descriptor-wallet-manager'
import { useCryptoStore } from '@/stores/cryptoStore'
import { ensureSecretsChannel } from '@/workers/secrets-channel'
import type { AddressType, BitcoinNetwork } from '@/workers/crypto-types'

export type E2eDescriptorBalanceSeed = {
  walletName: string
  network: BitcoinNetwork
  addressType: AddressType
  amountSats: number
}

/**
 * Writes a local confirmed receive into one descriptor row.
 * The coin is not broadcast. Dev builds only, so Playwright can show a known mainnet total.
 */
export async function seedDescriptorBalanceForE2e(
  seed: E2eDescriptorBalanceSeed,
): Promise<void> {
  if (!import.meta.env.DEV) {
    throw new Error('Descriptor balance seed is only available in dev builds')
  }
  const walletName = seed.walletName.trim()
  if (walletName.length === 0) {
    throw new Error('Wallet name is required')
  }
  if (!Number.isInteger(seed.amountSats) || seed.amountSats <= 0) {
    throw new Error('Seed amount must be a positive integer number of sats')
  }

  await ensureSchemaAndDataMigrated()
  await ensureSecretsChannel()
  await awaitInFlightWalletSecretsWrites()

  const walletDb = getDatabase()
  const walletRows = await walletDb
    .selectFrom('wallets')
    .select(['wallet_id', 'name'])
    .execute()
  const matchedWallet = walletRows.find((walletRow) => walletRow.name.trim() === walletName)
  if (matchedWallet == null) {
    throw new Error(`No wallet named ${walletName}`)
  }

  const encryptedBlobs = await getWalletSecretsEncrypted(walletDb, matchedWallet.wallet_id)
  const descriptorRow = await persistDescriptorWalletRowIfMissing({
    walletDb,
    walletId: matchedWallet.wallet_id,
    encryptedMnemonic: encryptedBlobs.mnemonic,
    targetNetwork: seed.network,
    targetAddressType: seed.addressType,
    targetAccountId: 0,
  })
  const { changesetWithSyntheticConfirmedReceive } = useCryptoStore.getState()
  const changesetJson = await changesetWithSyntheticConfirmedReceive({
    externalDescriptor: descriptorRow.externalDescriptor,
    internalDescriptor: descriptorRow.internalDescriptor,
    network: seed.network,
    changesetJson: descriptorRow.changeSet,
    amountSats: seed.amountSats,
  })
  await updateDescriptorWalletChangeset({
    walletId: matchedWallet.wallet_id,
    network: seed.network,
    addressType: seed.addressType,
    accountId: 0,
    changesetJson,
  })
}

export function ensureE2eDescriptorBalanceSeed(): void {
  if (!import.meta.env.DEV || typeof window === 'undefined') {
    return
  }
  if (window.__e2eSeedDescriptorBalance != null) {
    return
  }
  window.__e2eSeedDescriptorBalance = seedDescriptorBalanceForE2e
}
