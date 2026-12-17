import type { EncryptedBlobMessage } from '@/workers/secrets-channel-types'
import type { EncryptedBlob } from '@/lib/shared/encrypted-blob-types'
import type {
  EncryptedMnemonicForWallet,
  RevealStoredMnemonicParams,
  SameMnemonicSearchResult,
  SplitSecretsCiphertextRow,
} from '@/workers/encryption-api'
import {
  decryptOrNull,
  passwordOpensCiphertext as ciphertextOpensWithPassword,
  reencryptSplitSecrets as rewrapSplitSecrets,
} from '@/workers/password-ciphertext-ops'
import { findFirstWalletIdWithSameMnemonic as compareEncryptedMnemonics } from '@/workers/find-first-wallet-id-with-same-mnemonic'
import {
  beginSecretsSession,
  endSecretsSession,
  encryptedBlobMessageToStoreFields,
  isSecretsSessionActive,
  requireSessionPassword,
  withSessionPassword,
} from '@/workers/encryption-secrets-session'
import { assertRevealableMnemonic } from '@/workers/revealable-mnemonic'
import {
  assertNearZeroSessionSecret,
  NEAR_ZERO_WRAPPER_PASSWORD,
} from '@/workers/near-zero-session-secret'

export type SessionEncryptFn = (password: string, plaintext: string) => Promise<EncryptedBlob>
export type SessionDecryptFn = (
  password: string,
  encrypted: EncryptedBlob,
) => Promise<string>

async function decryptWrappedNearZeroSessionSecret(
  encrypted: EncryptedBlob,
  doDecrypt: SessionDecryptFn,
): Promise<string> {
  const plaintext = await doDecrypt(NEAR_ZERO_WRAPPER_PASSWORD, encrypted)
  return assertNearZeroSessionSecret(plaintext)
}

export async function revealMnemonicWithCredential(
  { encryptedMnemonic, password, wrappedNearZeroSecret }: RevealStoredMnemonicParams,
  doDecrypt: SessionDecryptFn,
): Promise<string> {
  if (typeof password === 'string' && password.length > 0 && wrappedNearZeroSecret == null) {
    return assertRevealableMnemonic(await doDecrypt(password, encryptedMnemonic))
  }
  if (password === undefined && wrappedNearZeroSecret != null) {
    const nearZeroSecret = await decryptWrappedNearZeroSessionSecret(wrappedNearZeroSecret, doDecrypt)
    return assertRevealableMnemonic(await doDecrypt(nearZeroSecret, encryptedMnemonic))
  }
  throw new Error('Mnemonic reveal requires an explicit credential')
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

    async sessionOpensCiphertext(encrypted: EncryptedBlob): Promise<boolean> {
      return withSessionPassword((password) =>
        ciphertextOpensWithPassword(password, encrypted, doDecrypt),
      )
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

    async unwrapNearZeroSessionSecret(encrypted: EncryptedBlob): Promise<string> {
      return decryptWrappedNearZeroSessionSecret(encrypted, doDecrypt)
    },

    async revealStoredMnemonic(params: RevealStoredMnemonicParams): Promise<string> {
      return revealMnemonicWithCredential(params, doDecrypt)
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
