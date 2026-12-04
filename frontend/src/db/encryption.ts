import { getEncryptionWorker } from '@/workers/encryption-factory'
import type { EncryptedBlob } from '@/lib/shared/encrypted-blob-types'
import type {
  EncryptedMnemonicForWallet,
  RevealStoredMnemonicParams,
  SameMnemonicSearchResult,
  SplitSecretsCiphertextRow,
} from '@/workers/encryption-api'

/** Re-export so wallet-persistence and tests keep the same import shape. */
export type { EncryptedBlob } from '@/lib/shared/encrypted-blob-types'

/**
 * Encrypts plaintext using Argon2id KDF + AES-256-GCM using
 * the active wallet secrets session in the encryption worker.
 * Key derivation and encryption run in the encryption worker
 * key material never touches the main thread.
 *
 * @param plaintext - Data to encrypt (will be UTF-8 encoded)
 * @returns Encrypted blob with ciphertext, IV, and salt
 */
export async function encryptData(plaintext: string): Promise<EncryptedBlob> {
  return getEncryptionWorker().encryptData(plaintext)
}

/**
 * Whether the active secrets session opens `encrypted`. The plaintext stays in the worker.
 */
export async function sessionOpensCiphertext(encrypted: EncryptedBlob): Promise<boolean> {
  return getEncryptionWorker().sessionOpensCiphertext(encrypted)
}

/**
 * Asks the encryption worker which stored mnemonic matches `candidateMnemonic`.
 * The worker returns only wallet ids and an outcome. Stored phrases stay in the worker.
 */
export async function findFirstWalletIdWithSameMnemonic(
  candidateMnemonic: string,
  encryptedMnemonics: readonly EncryptedMnemonicForWallet[],
): Promise<SameMnemonicSearchResult> {
  return getEncryptionWorker().findFirstWalletIdWithSameMnemonic(
    candidateMnemonic,
    encryptedMnemonics,
  )
}

/** One-shot encrypt with an explicit password (near-zero wrapper, change-password, tests). */
export async function encryptDataWithPassword(
  password: string,
  plaintext: string,
): Promise<EncryptedBlob> {
  return getEncryptionWorker().encryptDataWithPassword(password, plaintext)
}

/**
 * Unwraps a near-zero session secret. The worker uses the public wrapper password
 * and returns the secret only when it is the canonical 32-byte value.
 */
export async function unwrapNearZeroSessionSecret(
  encrypted: EncryptedBlob,
): Promise<string> {
  return getEncryptionWorker().unwrapNearZeroSessionSecret(encrypted)
}

/**
 * Decrypts a stored mnemonic ciphertext in the encryption worker using an explicit credential.
 * Returns the phrase only when it is a 12- or 24-word mnemonic.
 */
export async function revealStoredMnemonic(params: RevealStoredMnemonicParams): Promise<string> {
  return getEncryptionWorker().revealStoredMnemonic(params)
}

/** Whether `password` opens `encrypted`. The plaintext stays in the encryption worker. */
export async function passwordOpensCiphertext(
  password: string,
  encrypted: EncryptedBlob,
): Promise<boolean> {
  return getEncryptionWorker().passwordOpensCiphertext(password, encrypted)
}

/**
 * Re-wraps each wallet's payload and mnemonic under `newPassword`.
 * Plaintext stays in the encryption worker. The caller writes the returned blobs.
 */
export async function reencryptSplitSecrets(
  oldPassword: string,
  newPassword: string,
  rows: readonly SplitSecretsCiphertextRow[],
): Promise<SplitSecretsCiphertextRow[]> {
  return getEncryptionWorker().reencryptSplitSecrets(oldPassword, newPassword, rows)
}
