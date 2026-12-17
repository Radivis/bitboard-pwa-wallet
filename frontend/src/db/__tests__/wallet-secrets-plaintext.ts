/**
 * Test-only plaintext reads and payload patches.
 * Production code must not import this module. It calls the mock encryption worker directly.
 */
import type { Kysely } from 'kysely'
import type { Database } from '../schema'
import { getMockEncryptionWorker } from './mock-encryption-worker'
import {
  WALLET_SECRETS_CAS_MAX_RETRIES,
  getWalletSecretsEncrypted,
  getWalletSecretsEncryptedWithRevision,
  putSplitWalletSecretsEncryptedIfRevisionMatches,
  withWalletSecretsCriticalSection,
  type PutSplitWalletSecretsEncryptedInput,
} from '../wallet-persistence'
import {
  assembleWalletSecrets,
  parseWalletPayloadJson,
  type WalletSecrets,
  type WalletSecretsPayload,
} from '@/lib/wallet/wallet-domain-types'

export type UpdateWalletSecretsPayloadWithRetryInput = {
  walletDb: Kysely<Database>
  walletId: number
  transform: (
    payload: WalletSecretsPayload,
  ) => WalletSecretsPayload | Promise<WalletSecretsPayload>
  maxRetries?: number
  writeAlongsideInTransaction?: (transaction: Kysely<Database>) => Promise<void>
}

function mockWorker() {
  return getMockEncryptionWorker()
}

/** Loads and decrypts the payload only. Requires a split-format row. */
export async function loadWalletSecretsPayload(
  walletDb: Kysely<Database>,
  walletId: number,
): Promise<WalletSecretsPayload> {
  const encrypted = await getWalletSecretsEncrypted(walletDb, walletId)
  const plaintext = await mockWorker().decryptData(encrypted.payload)
  return parseWalletPayloadJson(plaintext)
}

/** Loads and decrypts payload and mnemonic. */
export async function loadWalletSecrets(
  walletDb: Kysely<Database>,
  walletId: number,
): Promise<WalletSecrets> {
  const encrypted = await getWalletSecretsEncrypted(walletDb, walletId)
  const worker = mockWorker()
  const payloadPlaintext = await worker.decryptData(encrypted.payload)
  const mnemonicPlaintext = await worker.decryptData(encrypted.mnemonic)
  return assembleWalletSecrets(mnemonicPlaintext, parseWalletPayloadJson(payloadPlaintext))
}

/** One-shot decrypt when no secrets session is active. */
export async function loadWalletSecretsWithPassword(
  walletDb: Kysely<Database>,
  password: string,
  walletId: number,
): Promise<WalletSecrets> {
  const encrypted = await getWalletSecretsEncrypted(walletDb, walletId)
  const worker = mockWorker()
  const payloadPlaintext = await worker.decryptDataWithPassword(password, encrypted.payload)
  const mnemonicPlaintext = await worker.decryptDataWithPassword(password, encrypted.mnemonic)
  return assembleWalletSecrets(mnemonicPlaintext, parseWalletPayloadJson(payloadPlaintext))
}

async function putPayloadAndWriteAlongsideIfRevisionMatches(params: {
  walletDb: Kysely<Database>
  walletId: number
  blobs: PutSplitWalletSecretsEncryptedInput
  expectedRevision: number
  writeAlongsideInTransaction: (transaction: Kysely<Database>) => Promise<void>
}): Promise<boolean> {
  const { walletDb, walletId, blobs, expectedRevision, writeAlongsideInTransaction } = params
  return walletDb.transaction().execute(async (transaction) => {
    const updated = await putSplitWalletSecretsEncryptedIfRevisionMatches(
      transaction,
      walletId,
      blobs,
      expectedRevision,
    )
    if (updated) {
      await writeAlongsideInTransaction(transaction)
    }
    return updated
  })
}

async function updateWalletSecretsPayloadWithRetryImpl({
  walletDb,
  walletId,
  transform,
  maxRetries = WALLET_SECRETS_CAS_MAX_RETRIES,
  writeAlongsideInTransaction,
}: UpdateWalletSecretsPayloadWithRetryInput): Promise<void> {
  for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
    const current = await getWalletSecretsEncryptedWithRevision(walletDb, walletId)
    const payloadPlaintext = await mockWorker().decryptData(current.payload)
    const payload = parseWalletPayloadJson(payloadPlaintext)
    const nextPayload = await transform(payload)
    const encryptedPayload = await mockWorker().encryptData(JSON.stringify(nextPayload))
    const blobs: PutSplitWalletSecretsEncryptedInput = {
      payload: {
        ciphertext: encryptedPayload.ciphertext,
        iv: encryptedPayload.iv,
        salt: encryptedPayload.salt,
        kdfPhc: encryptedPayload.kdfPhc,
      },
    }
    const updated = writeAlongsideInTransaction
      ? await putPayloadAndWriteAlongsideIfRevisionMatches({
          walletDb,
          walletId,
          blobs,
          expectedRevision: current.revision,
          writeAlongsideInTransaction,
        })
      : await putSplitWalletSecretsEncryptedIfRevisionMatches(
          walletDb,
          walletId,
          blobs,
          current.revision,
        )
    if (updated) return
  }
  throw new Error(`Failed to update encrypted wallet secrets after ${maxRetries} CAS retries`)
}

export function updateWalletSecretsPayloadWithRetry(
  input: UpdateWalletSecretsPayloadWithRetryInput,
): Promise<void> {
  return withWalletSecretsCriticalSection(() => updateWalletSecretsPayloadWithRetryImpl(input))
}
