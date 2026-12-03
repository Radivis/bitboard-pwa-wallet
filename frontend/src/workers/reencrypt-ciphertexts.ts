import type { EncryptedBlob } from '@/lib/shared/encrypted-blob-types'
import type { SplitSecretsCiphertextRow } from '@/workers/encryption-api'

type DecryptCiphertext = (password: string, encrypted: EncryptedBlob) => Promise<string>
type EncryptCiphertext = (password: string, plaintext: string) => Promise<EncryptedBlob>

/** Decrypts and discards the plaintext. A failed decrypt is a closed ciphertext. */
export async function passwordOpensCiphertext(
  password: string,
  encrypted: EncryptedBlob,
  decrypt: DecryptCiphertext,
): Promise<boolean> {
  try {
    await decrypt(password, encrypted)
    return true
  } catch {
    return false
  }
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
  decrypt: DecryptCiphertext,
  encrypt: EncryptCiphertext,
  beforeEncrypt?: () => Promise<void>,
): Promise<SplitSecretsCiphertextRow[]> {
  const plaintexts = await decryptEveryRow(rows, oldPassword, decrypt)
  await beforeEncrypt?.()
  return encryptEveryRow(plaintexts, newPassword, encrypt)
}

async function decryptEveryRow(
  rows: readonly SplitSecretsCiphertextRow[],
  oldPassword: string,
  decrypt: DecryptCiphertext,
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
  encrypt: EncryptCiphertext,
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
