import { getDatabase } from '@/db/database'
import { getWalletSecretsEncrypted } from '@/db/wallet-persistence'
import type { EncryptedBlobForDb } from '@/workers/crypto-api'
import type { AddressType } from '@/lib/wallet/wallet-domain-types'

export interface WalletLoadSigningContext {
  encryptedMnemonic: EncryptedBlobForDb
  addressType: AddressType
  accountId: number
}

/** Ciphertext plus the descriptor coordinates a sign call needs. Does not decrypt. */
export async function signingContextForWalletLoad(params: {
  walletId: number
  addressType: AddressType
  accountId: number
}): Promise<WalletLoadSigningContext> {
  const encryptedSecrets = await getWalletSecretsEncrypted(getDatabase(), params.walletId)
  return {
    encryptedMnemonic: encryptedSecrets.mnemonic,
    addressType: params.addressType,
    accountId: params.accountId,
  }
}
