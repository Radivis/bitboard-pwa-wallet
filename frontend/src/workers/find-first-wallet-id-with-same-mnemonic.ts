import type { EncryptedMnemonicForWallet } from '@/workers/encryption-api'
import type { EncryptedBlob } from '@/lib/shared/encrypted-blob-types'

/** Same identity the import field uses, plus case folding, so pasted phrases match stored ones. */
function normalizeMnemonicForComparison(mnemonic: string): string {
  return mnemonic.trim().split(/\s+/).filter(Boolean).join(' ').toLowerCase()
}

/**
 * Decrypts mnemonic ciphertext in the given order and returns the first matching wallet id.
 * Stops at the first match. A decrypt failure rejects so a broken row cannot hide a duplicate.
 */
export async function findFirstWalletIdWithSameMnemonic(
  candidateMnemonic: string,
  encryptedMnemonics: readonly EncryptedMnemonicForWallet[],
  decryptMnemonic: (encrypted: EncryptedBlob) => Promise<string>,
): Promise<number | null> {
  if (encryptedMnemonics.length === 0) return null

  const normalizedCandidate = normalizeMnemonicForComparison(candidateMnemonic)
  for (const encryptedMnemonic of encryptedMnemonics) {
    const storedMnemonic = await decryptMnemonic(encryptedMnemonic.mnemonic)
    if (normalizeMnemonicForComparison(storedMnemonic) === normalizedCandidate) {
      return encryptedMnemonic.walletId
    }
  }
  return null
}
