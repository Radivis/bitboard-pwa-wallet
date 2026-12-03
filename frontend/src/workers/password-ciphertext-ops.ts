import type { EncryptedBlob } from '@/lib/shared/encrypted-blob-types'
import type { SplitSecretsCiphertextRow } from '@/workers/encryption-api'
import type {
  SessionDecryptFn,
  SessionEncryptFn,
} from '@/workers/encryption-secrets-session-api'

/** Maps a failed decrypt to null. The password is resolved by the caller, so session errors still throw. */
export async function decryptOrNull(
  decrypt: SessionDecryptFn,
  password: string,
  encrypted: EncryptedBlob,
): Promise<string | null> {
  try {
    return await decrypt(password, encrypted)
  } catch {
    return null
  }
}

/** Decrypts and discards the plaintext. A failed decrypt is a closed ciphertext. */
export async function passwordOpensCiphertext(
  password: string,
  encrypted: EncryptedBlob,
  decrypt: SessionDecryptFn,
): Promise<boolean> {
  return (await decryptOrNull(decrypt, password, encrypted)) !== null
}

type SplitSecretsPlaintext = {
  walletId: number
  payload: string
  mnemonic: string
}

/**
 * Re-wraps each wallet's payload and mnemonic under `newPassword`.
 * Every decrypt finishes before `beforeEncrypt` and before any encrypt, so a bad row
 * produces no new ciphertext.
 */
export async function reencryptSplitSecrets(
  oldPassword: string,
  newPassword: string,
  rows: readonly SplitSecretsCiphertextRow[],
  decrypt: SessionDecryptFn,
  encrypt: SessionEncryptFn,
  beforeEncrypt?: () => Promise<void>,
): Promise<SplitSecretsCiphertextRow[]> {
  const plaintexts = await decryptEveryRow(rows, oldPassword, decrypt)
  await beforeEncrypt?.()
  return encryptEveryRow(plaintexts, newPassword, encrypt)
}

async function decryptEveryRow(
  rows: readonly SplitSecretsCiphertextRow[],
  oldPassword: string,
  decrypt: SessionDecryptFn,
): Promise<SplitSecretsPlaintext[]> {
  const plaintexts: SplitSecretsPlaintext[] = []
  for (const row of rows) {
    plaintexts.push({
      walletId: row.walletId,
      payload: await decrypt(oldPassword, row.payload),
      mnemonic: await decrypt(oldPassword, row.mnemonic),
    })
  }
  return plaintexts
}

async function encryptEveryRow(
  plaintexts: readonly SplitSecretsPlaintext[],
  newPassword: string,
  encrypt: SessionEncryptFn,
): Promise<SplitSecretsCiphertextRow[]> {
  const rewrapped: SplitSecretsCiphertextRow[] = []
  for (const plaintext of plaintexts) {
    rewrapped.push({
      walletId: plaintext.walletId,
      payload: await encrypt(newPassword, plaintext.payload),
      mnemonic: await encrypt(newPassword, plaintext.mnemonic),
    })
  }
  return rewrapped
}
