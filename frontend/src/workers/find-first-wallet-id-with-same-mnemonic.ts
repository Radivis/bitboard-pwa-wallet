import type {
  EncryptedMnemonicForWallet,
  SameMnemonicSearchResult,
} from '@/workers/encryption-api'
import type { EncryptedBlob } from '@/lib/shared/encrypted-blob-types'

/** Returns the plaintext, or null when this ciphertext cannot be decrypted. */
export type DecryptStoredMnemonic = (encrypted: EncryptedBlob) => Promise<string | null>

/** Same identity the import field uses, plus case folding, so pasted phrases match stored ones. */
function normalizeMnemonicForComparison(mnemonic: string): string {
  return mnemonic.trim().split(/\s+/).filter(Boolean).join(' ').toLowerCase()
}

/**
 * Decrypts mnemonic ciphertext in the given order and stops at the first match or the first
 * row that cannot be decrypted, so a broken row cannot hide a duplicate.
 * Errors thrown by `decryptMnemonic` (for example an ended session) reject.
 */
export async function findFirstWalletIdWithSameMnemonic(
  candidateMnemonic: string,
  encryptedMnemonics: readonly EncryptedMnemonicForWallet[],
  decryptMnemonic: DecryptStoredMnemonic,
): Promise<SameMnemonicSearchResult> {
  const normalizedCandidate = normalizeMnemonicForComparison(candidateMnemonic)
  for (const encryptedMnemonic of encryptedMnemonics) {
    const storedMnemonic = await decryptMnemonic(encryptedMnemonic.mnemonic)
    if (storedMnemonic == null) {
      return { outcome: 'undecryptable', walletId: encryptedMnemonic.walletId }
    }
    if (normalizeMnemonicForComparison(storedMnemonic) === normalizedCandidate) {
      return { outcome: 'found', walletId: encryptedMnemonic.walletId }
    }
  }
  return { outcome: 'notFound' }
}
