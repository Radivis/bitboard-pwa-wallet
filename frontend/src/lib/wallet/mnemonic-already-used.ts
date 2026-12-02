import type { Kysely } from 'kysely'
import { findFirstWalletIdWithSameMnemonic } from '@/db/encryption'
import type { Database } from '@/db/schema'
import { listEncryptedWalletMnemonics } from '@/db/wallet-persistence'

export type WalletWithSameMnemonic = {
  walletId: number
  name: string
}

export function mnemonicAlreadyUsedErrorMessage(walletName: string): string {
  return `This seed phrase is already used by “${walletName}”.`
}

/**
 * Asks the encryption worker whether any stored mnemonic matches.
 * A decrypt failure rejects the whole check so a broken row cannot hide a duplicate.
 */
export async function findWalletWithSameMnemonic(
  walletDb: Kysely<Database>,
  mnemonic: string,
): Promise<WalletWithSameMnemonic | null> {
  const encryptedMnemonics = await listEncryptedWalletMnemonics(walletDb)
  if (encryptedMnemonics.length === 0) return null

  const walletId = await findFirstWalletIdWithSameMnemonic(mnemonic, encryptedMnemonics)
  if (walletId == null) return null

  const name = await loadWalletName(walletDb, walletId)
  return { walletId, name }
}

async function loadWalletName(walletDb: Kysely<Database>, walletId: number): Promise<string> {
  const walletRow = await walletDb
    .selectFrom('wallets')
    .select('name')
    .where('wallet_id', '=', walletId)
    .executeTakeFirst()
  if (walletRow == null) {
    throw new Error(`Wallet ${walletId} not found`)
  }
  return walletRow.name
}
