import type { Kysely } from 'kysely'
import type { Database } from '@/db/schema'
import { revealStoredMnemonic } from '@/db/encryption'
import { getWalletSecretsEncrypted } from '@/db/wallet-persistence'
import type { MnemonicRevealCredential } from '@/workers/encryption-api'

/**
 * Loads the mnemonic ciphertext and asks the encryption worker for the phrase with a credential.
 * The payload ciphertext stays unread.
 */
export async function revealWalletMnemonic({
  walletDb,
  walletId,
  ...credential
}: MnemonicRevealCredential & { walletDb: Kysely<Database>; walletId: number }): Promise<string> {
  const { mnemonic } = await getWalletSecretsEncrypted(walletDb, walletId)
  return revealStoredMnemonic({ ...credential, encryptedMnemonic: mnemonic })
}
