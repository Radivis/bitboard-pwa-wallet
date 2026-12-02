import type { EncryptedBlob } from '@/lib/shared/encrypted-blob-types'
import { ARGON2_KDF_PHC_PRODUCTION } from '@/lib/shared/kdf-phc-constants'

export type { EncryptedBlob }

/** Mnemonic ciphertext for one wallet, sent to the encryption worker for comparison. */
export type EncryptedMnemonicForWallet = {
  walletId: number
  mnemonic: EncryptedBlob
}

/** Outcome of comparing a candidate phrase with stored mnemonics. Carries no plaintext. */
export type SameMnemonicSearchResult =
  | { outcome: 'found'; walletId: number }
  | { outcome: 'notFound' }
  | { outcome: 'undecryptable'; walletId: number }

export interface EncryptionService {
  setSecretsPort(port: MessagePort): Promise<void>
  beginSecretsSession(password: string): Promise<void>
  endSecretsSession(): Promise<void>
  isSecretsSessionActive(): Promise<boolean>
  deriveKeyBytes(
    password: string,
    salt: Uint8Array,
    kdfPhc: string,
  ): Promise<Uint8Array>
  encryptData(plaintext: string): Promise<EncryptedBlob>
  decryptData(encrypted: EncryptedBlob): Promise<string>
  /**
   * Decrypts stored mnemonics inside the worker and reports the first wallet whose phrase
   * matches `candidateMnemonic`, or the first wallet whose mnemonic cannot be decrypted.
   * Plaintext mnemonics stay in the worker. Rejects if the secrets session is not active.
   */
  findFirstWalletIdWithSameMnemonic(
    candidateMnemonic: string,
    encryptedMnemonics: readonly EncryptedMnemonicForWallet[],
  ): Promise<SameMnemonicSearchResult>
  /** One-shot encrypt without an active wallet session (near-zero wrapper, tests). */
  encryptDataWithPassword(password: string, plaintext: string): Promise<EncryptedBlob>
  /** One-shot decrypt without an active wallet session. */
  decryptDataWithPassword(password: string, encrypted: EncryptedBlob): Promise<string>
  /** ML-DSA-65 signed manifest JSON (pretty-printed). */
  signWalletBackupManifest(
    sqliteBytes: Uint8Array,
    password: string,
    salt: Uint8Array,
    kdfPhc: string,
  ): Promise<string>
  /** Throws if signature invalid or password wrong. */
  verifyWalletBackupManifest(
    sqliteBytes: Uint8Array,
    password: string,
    manifestJson: string,
  ): Promise<void>
}

/** Default KDF PHC when callers omit it (production Argon2id profile). */
export const DEFAULT_KDF_PHC_FOR_DERIVE = ARGON2_KDF_PHC_PRODUCTION
