import type { EncryptedBlobMessage } from '@/workers/secrets-channel-types'
import type { EncryptedBlob } from '@/lib/shared/encrypted-blob-types'
import type {
  EncryptedMnemonicForWallet,
  SameMnemonicSearchResult,
  SplitSecretsCiphertextRow,
} from '@/workers/encryption-api'
import {
  passwordOpensCiphertext as ciphertextOpensWithPassword,
  reencryptSplitSecrets as rewrapSplitSecrets,
} from '@/workers/reencrypt-ciphertexts'
import { findFirstWalletIdWithSameMnemonic as compareEncryptedMnemonics } from '@/workers/find-first-wallet-id-with-same-mnemonic'
import {
  beginSecretsSession,
  endSecretsSession,
  encryptedBlobMessageToStoreFields,
  isSecretsSessionActive,
  requireSessionPassword,
  withSessionPassword,
} from '@/workers/encryption-secrets-session'

export type SessionEncryptFn = (password: string, plaintext: string) => Promise<EncryptedBlob>
export type SessionDecryptFn = (
  password: string,
  encrypted: EncryptedBlob,
) => Promise<string>

/** Maps a failed decrypt to null. The password is resolved by the caller, so session errors still throw. */
export async function decryptOrNull(
  doDecrypt: SessionDecryptFn,
  password: string,
  encrypted: EncryptedBlob,
): Promise<string | null> {
  try {
    return await doDecrypt(password, encrypted)
  } catch {
    return null
  }
}

export function createSecretsSessionChannelApi(
  doEncrypt: SessionEncryptFn,
  doDecrypt: SessionDecryptFn,
) {
  return {
    async beginSession(password: string): Promise<void> {
      beginSecretsSession(password)
    },

    async endSession(): Promise<void> {
      endSecretsSession()
    },

    async isSessionActive(): Promise<boolean> {
      return isSecretsSessionActive()
    },

    async decrypt(encryptedBlob: EncryptedBlobMessage): Promise<string> {
      return withSessionPassword((password) =>
        doDecrypt(password, encryptedBlobMessageToStoreFields(encryptedBlob)),
      )
    },

    async encrypt(plaintext: string): Promise<EncryptedBlobMessage> {
      const blob = await withSessionPassword((password) => doEncrypt(password, plaintext))
      return {
        ciphertext: blob.ciphertext,
        iv: blob.iv,
        salt: blob.salt,
        kdfPhc: blob.kdfPhc,
      }
    },
  }
}

export function createEncryptionServiceSessionApi(
  doEncrypt: SessionEncryptFn,
  doDecrypt: SessionDecryptFn,
) {
  return {
    async beginSecretsSession(password: string): Promise<void> {
      beginSecretsSession(password)
    },

    async endSecretsSession(): Promise<void> {
      endSecretsSession()
    },

    async isSecretsSessionActive(): Promise<boolean> {
      return isSecretsSessionActive()
    },

    async encryptData(plaintext: string): Promise<EncryptedBlob> {
      return withSessionPassword((password) => doEncrypt(password, plaintext))
    },

    async decryptData(encrypted: EncryptedBlob): Promise<string> {
      return withSessionPassword((password) => doDecrypt(password, encrypted))
    },

    async findFirstWalletIdWithSameMnemonic(
      candidateMnemonic: string,
      encryptedMnemonics: readonly EncryptedMnemonicForWallet[],
    ): Promise<SameMnemonicSearchResult> {
      // Not counted as in flight: one Argon2 run per wallet would block lock for the whole loop.
      // Each row re-reads the session, so the row after a lock throws. Nothing is written back.
      return compareEncryptedMnemonics(candidateMnemonic, encryptedMnemonics, (encrypted) =>
        decryptOrNull(doDecrypt, requireSessionPassword(), encrypted),
      )
    },

    async encryptDataWithPassword(password: string, plaintext: string): Promise<EncryptedBlob> {
      return doEncrypt(password, plaintext)
    },

    async decryptDataWithPassword(password: string, encrypted: EncryptedBlob): Promise<string> {
      return doDecrypt(password, encrypted)
    },

    async passwordOpensCiphertext(password: string, encrypted: EncryptedBlob): Promise<boolean> {
      return ciphertextOpensWithPassword(password, encrypted, doDecrypt)
    },

    async reencryptSplitSecrets(
      oldPassword: string,
      newPassword: string,
      rows: readonly SplitSecretsCiphertextRow[],
    ): Promise<SplitSecretsCiphertextRow[]> {
      return rewrapSplitSecrets(oldPassword, newPassword, rows, doDecrypt, doEncrypt)
    },
  }
}
