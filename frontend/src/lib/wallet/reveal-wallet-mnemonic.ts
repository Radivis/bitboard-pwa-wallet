import type { Kysely } from 'kysely'
import type { Database } from '@/db/schema'
import { revealStoredMnemonic } from '@/db/encryption'
import { getWalletSecretsEncrypted } from '@/db/wallet-persistence'

/**
 * Loads the mnemonic ciphertext and asks the encryption worker for the phrase.
 * The payload ciphertext stays unread.
 */
export async function revealWalletMnemonic(params: {
  walletDb: Kysely<Database>
  walletId: number
  password?: string
}): Promise<string> {
  const { mnemonic } = await getWalletSecretsEncrypted(params.walletDb, params.walletId)
  return revealStoredMnemonic({
    encryptedMnemonic: mnemonic,
    password: params.password,
  })
}
