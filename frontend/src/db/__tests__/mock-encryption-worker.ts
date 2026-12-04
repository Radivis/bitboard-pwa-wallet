/**
 * Fast mock encryption worker for unit tests (PBKDF2 + AES-GCM).
 * Production uses the real encryption worker with Argon2id WASM.
 */
import { pbkdf2Sync } from 'node:crypto'
import type { EncryptedBlob } from '@/lib/shared/encrypted-blob-types'
import { ARGON2_KDF_PHC_PRODUCTION } from '@/lib/shared/kdf-phc-constants'
import type {
  EncryptedMnemonicForWallet,
  SameMnemonicSearchResult,
  SplitSecretsCiphertextRow,
} from '@/workers/encryption-api'
import {
  decryptOrNull,
  passwordOpensCiphertext as ciphertextOpensWithPassword,
  reencryptSplitSecrets as rewrapSplitSecrets,
} from '@/workers/password-ciphertext-ops'
import { findFirstWalletIdWithSameMnemonic as compareEncryptedMnemonics } from '@/workers/find-first-wallet-id-with-same-mnemonic'
import { MSG_SECRETS_SESSION_ALREADY_ACTIVE } from '@/workers/encryption-secrets-session'
import { assertRevealableMnemonic } from '@/workers/revealable-mnemonic'
import {
  assertNearZeroSessionSecret,
  NEAR_ZERO_WRAPPER_PASSWORD,
} from '@/workers/near-zero-session-secret'

const SALT_LENGTH_BYTES = 16
const IV_LENGTH_BYTES = 12

let sessionPassword: string | null = null
let beforeNextEncryptWithPassword: (() => Promise<void>) | null = null

const CONCURRENT_WRITE_HEAD_START_MS = 20

/**
 * On the next password re-wrap, after every wallet has been decrypted, or the next
 * `encryptDataWithPassword`: starts `concurrentWrite` and gives it a short head start
 * before encryption continues.
 */
export function interleaveBeforeNextEncryptWithPassword(concurrentWrite: () => Promise<void>): {
  awaitConcurrentWrite: () => Promise<void>
} {
  let concurrentWritePromise: Promise<void> | null = null
  beforeNextEncryptWithPassword = async () => {
    concurrentWritePromise = concurrentWrite()
    await Promise.race([
      concurrentWritePromise.catch(() => undefined),
      new Promise((resolve) => setTimeout(resolve, CONCURRENT_WRITE_HEAD_START_MS)),
    ])
  }
  return {
    awaitConcurrentWrite: () => concurrentWritePromise ?? Promise.resolve(),
  }
}

async function runBeforeNextEncryptWithPasswordHook(): Promise<void> {
  const hook = beforeNextEncryptWithPassword
  beforeNextEncryptWithPassword = null
  await hook?.()
}

async function deriveKey(password: string, salt: Uint8Array): Promise<CryptoKey> {
  const rawKey = new Uint8Array(
    pbkdf2Sync(password, salt, 1000, 32, 'sha256')
  )
  return crypto.subtle.importKey(
    'raw',
    rawKey as BufferSource,
    'AES-GCM',
    false,
    ['encrypt', 'decrypt']
  )
}

async function encryptWithPassword(password: string, plaintext: string): Promise<EncryptedBlob> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_LENGTH_BYTES))
  const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH_BYTES))
  const key = await deriveKey(password, salt)
  const plaintextBytes = new TextEncoder().encode(plaintext)
  const ciphertextBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    plaintextBytes
  )
  return {
    ciphertext: new Uint8Array(ciphertextBuffer),
    iv,
    salt,
    kdfPhc: ARGON2_KDF_PHC_PRODUCTION,
  }
}

async function decryptWithPassword(password: string, encrypted: EncryptedBlob): Promise<string> {
  const key = await deriveKey(password, encrypted.salt)
  try {
    const plaintextBytes = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: encrypted.iv as unknown as BufferSource },
      key,
      encrypted.ciphertext as unknown as BufferSource
    )
    return new TextDecoder().decode(plaintextBytes)
  } catch {
    throw new Error('Decryption failed: incorrect password or corrupted data')
  }
}

function requireSessionPassword(): string {
  if (sessionPassword == null) {
    throw new Error('Wallet secrets session is not active — unlock the wallet first')
  }
  return sessionPassword
}

export function getMockEncryptionWorker() {
  return {
    attachPeerWorker: async (_peer: string, _pagePort: MessagePort): Promise<void> => {},
    reattachPeerWorker: async (_peer: string): Promise<void> => {},
    terminatePeerWorker: async (_peer: string): Promise<void> => {},

    async beginSecretsSession(password: string): Promise<void> {
      if (sessionPassword != null) {
        throw new Error(MSG_SECRETS_SESSION_ALREADY_ACTIVE)
      }
      sessionPassword = password
    },

    async endSecretsSession(): Promise<void> {
      sessionPassword = null
    },

    async isSecretsSessionActive(): Promise<boolean> {
      return sessionPassword != null
    },

    deriveKeyBytes: async (
      password: string,
      salt: Uint8Array,
      _kdfPhc: string,
    ): Promise<Uint8Array> =>
      new Uint8Array(pbkdf2Sync(password, salt, 1000, 32, 'sha256')),

    async encryptData(plaintext: string): Promise<EncryptedBlob> {
      return encryptWithPassword(requireSessionPassword(), plaintext)
    },

    async decryptData(encrypted: EncryptedBlob): Promise<string> {
      return decryptWithPassword(requireSessionPassword(), encrypted)
    },

    async sessionOpensCiphertext(encrypted: EncryptedBlob): Promise<boolean> {
      return ciphertextOpensWithPassword(
        requireSessionPassword(),
        encrypted,
        decryptWithPassword,
      )
    },

    async findFirstWalletIdWithSameMnemonic(
      candidateMnemonic: string,
      encryptedMnemonics: readonly EncryptedMnemonicForWallet[],
    ): Promise<SameMnemonicSearchResult> {
      return compareEncryptedMnemonics(candidateMnemonic, encryptedMnemonics, (encrypted) =>
        decryptOrNull(decryptWithPassword, requireSessionPassword(), encrypted),
      )
    },

    async encryptDataWithPassword(password: string, plaintext: string): Promise<EncryptedBlob> {
      await runBeforeNextEncryptWithPasswordHook()
      return encryptWithPassword(password, plaintext)
    },

    async decryptDataWithPassword(password: string, encrypted: EncryptedBlob): Promise<string> {
      return decryptWithPassword(password, encrypted)
    },

    async unwrapNearZeroSessionSecret(encrypted: EncryptedBlob): Promise<string> {
      const plaintext = await decryptWithPassword(NEAR_ZERO_WRAPPER_PASSWORD, encrypted)
      return assertNearZeroSessionSecret(plaintext)
    },

    async revealStoredMnemonic(params: {
      encryptedMnemonic: EncryptedBlob
      password?: string
    }): Promise<string> {
      const password = params.password ?? requireSessionPassword()
      const plaintext = await decryptWithPassword(password, params.encryptedMnemonic)
      return assertRevealableMnemonic(plaintext)
    },

    async passwordOpensCiphertext(password: string, encrypted: EncryptedBlob): Promise<boolean> {
      return ciphertextOpensWithPassword(password, encrypted, decryptWithPassword)
    },

    async reencryptSplitSecrets(
      oldPassword: string,
      newPassword: string,
      rows: readonly SplitSecretsCiphertextRow[],
    ): Promise<SplitSecretsCiphertextRow[]> {
      return rewrapSplitSecrets(
        oldPassword,
        newPassword,
        rows,
        decryptWithPassword,
        encryptWithPassword,
        runBeforeNextEncryptWithPasswordHook,
      )
    },
  }
}

/** Reset mock session between tests. */
export function resetMockEncryptionWorkerSession(): void {
  sessionPassword = null
  beforeNextEncryptWithPassword = null
}
