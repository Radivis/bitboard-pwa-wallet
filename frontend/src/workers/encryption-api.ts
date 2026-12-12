import type { EncryptedBlob } from '@/lib/shared/encrypted-blob-types'
import type { HostedPeerKind } from '@/workers/hosted-peer-kind'

export type { EncryptedBlob }

/** Mnemonic ciphertext for one wallet, sent to the encryption worker for comparison. */
export type EncryptedMnemonicForWallet = {
  walletId: number
  mnemonic: EncryptedBlob
}

/** Payload and mnemonic ciphertext for one wallet. Re-encryption returns the same shape. */
export type SplitSecretsCiphertextRow = {
  walletId: number
  payload: EncryptedBlob
  mnemonic: EncryptedBlob
}

/** Outcome of comparing a candidate phrase with stored mnemonics. Carries no plaintext. */
export type SameMnemonicSearchResult =
  | { outcome: 'found'; walletId: number }
  | { outcome: 'notFound' }
  | { outcome: 'undecryptable'; walletId: number }

export type MnemonicRevealCredential =
  | { password: string; wrappedNearZeroSecret?: never }
  | { password?: never; wrappedNearZeroSecret: EncryptedBlob }

export type RevealStoredMnemonicParams = MnemonicRevealCredential & {
  encryptedMnemonic: EncryptedBlob
}

export interface EncryptionService {
  /**
   * Spawns `peer` and keeps the secrets port inside this worker.
   * `pagePort` goes to the child as its public API endpoint. The page keeps the other end.
   * `cancelPort` rejects this call as soon as the page posts on it. That post is not a
   * Comlink call, so it can run while this method is still waiting for the child.
   * After a failed attach the page needs a new channel: `pagePort` went to the failed child.
   */
  attachPeerWorker(
    peer: HostedPeerKind,
    pagePort: MessagePort,
    cancelPort: MessagePort,
  ): Promise<void>
  terminatePeerWorker(peer: HostedPeerKind): Promise<void>
  beginSecretsSession(password: string): Promise<void>
  endSecretsSession(): Promise<void>
  isSecretsSessionActive(): Promise<boolean>
  encryptData(plaintext: string): Promise<EncryptedBlob>
  /**
   * Decrypts `encrypted` with the active secrets session and returns whether that succeeded.
   * The plaintext stays in the worker.
   */
  sessionOpensCiphertext(encrypted: EncryptedBlob): Promise<boolean>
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
  /**
   * Decrypts a near-zero wrapped session secret with the public wrapper password.
   * Returns the secret only when it is the canonical base64 of 32 bytes.
   * A payload blob is rejected. The caller cannot pass a different password.
   */
  unwrapNearZeroSessionSecret(encrypted: EncryptedBlob): Promise<string>
  /**
   * Decrypts the mnemonic ciphertext with the supplied password or the secret in the supplied
   * near-zero wrapper. The active secrets session is never used to authorize reveal.
   * Plaintext that is not a 12- or 24-word mnemonic is rejected, so a payload blob cannot be read through this method.
   */
  revealStoredMnemonic(params: RevealStoredMnemonicParams): Promise<string>
  /**
   * Decrypts `encrypted` with `password` and returns whether that succeeded.
   * The plaintext stays in the worker.
   */
  passwordOpensCiphertext(password: string, encrypted: EncryptedBlob): Promise<boolean>
  /**
   * Decrypts each payload and mnemonic with `oldPassword`, then encrypts the same
   * plaintext with `newPassword`. A failed decrypt rejects before any new blob is produced.
   */
  reencryptSplitSecrets(
    oldPassword: string,
    newPassword: string,
    rows: readonly SplitSecretsCiphertextRow[],
  ): Promise<SplitSecretsCiphertextRow[]>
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

