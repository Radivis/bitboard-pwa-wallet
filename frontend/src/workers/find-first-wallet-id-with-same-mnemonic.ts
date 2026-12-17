import type {
  EncryptedMnemonicForWallet,
  SameMnemonicSearchResult,
} from '@/workers/encryption-api'
import type { EncryptedBlob } from '@/lib/shared/encrypted-blob-types'
import { normalizeMnemonic } from '@/lib/wallet/normalize-mnemonic'

/** Returns the plaintext, or null when this ciphertext cannot be decrypted. */
export type DecryptStoredMnemonic = (encrypted: EncryptedBlob) => Promise<string | null>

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
  const normalizedCandidate = normalizeMnemonic(candidateMnemonic)
  for (const encryptedMnemonic of encryptedMnemonics) {
    const storedMnemonic = await decryptMnemonic(encryptedMnemonic.mnemonic)
    if (storedMnemonic == null) {
      return { outcome: 'undecryptable', walletId: encryptedMnemonic.walletId }
    }
    if (normalizeMnemonic(storedMnemonic) === normalizedCandidate) {
      return { outcome: 'found', walletId: encryptedMnemonic.walletId }
    }
  }
  return { outcome: 'notFound' }
}
