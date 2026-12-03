import { sql, type Kysely } from 'kysely'
import type { Database } from './schema'
import {
  decryptData,
  decryptDataWithPassword,
  encryptData,
  reencryptSplitSecrets,
} from './encryption'
import { trackWalletSecretsWrite } from '@/db/wallet-secrets-write-tracker'
import type {
  EncryptedMnemonicForWallet,
  SplitSecretsCiphertextRow,
} from '@/workers/encryption-api'
import {
  deleteWalletDataMigrationMarkers,
  recordAllWalletDataMigrationsApplied,
} from '@/db/data-migrations/wallet-data-migration-markers'
import {
  isWalletWriterLockHeld,
  withWalletWriterLock,
} from '@/lib/shared/opfs-writer-lock'
import { createSerialTaskQueue } from '@/lib/shared/serial-task-queue'
import {
  assembleWalletSecrets,
  parseWalletPayloadJson,
  walletSecretsPayloadFromSecrets,
  type DescriptorWalletData,
  type WalletSecrets,
  type WalletSecretsPayload,
} from '@/lib/wallet/wallet-domain-types'
export type { DescriptorWalletData, WalletSecrets }
export type { WalletSecretsPayload } from '@/lib/wallet/wallet-domain-types'

async function withWalletSecretsWriterLock<T>(work: () => Promise<T>): Promise<T> {
  if (isWalletWriterLockHeld()) {
    return work()
  }
  return withWalletWriterLock(work)
}

/**
 * The writer lock is re-entrant for the whole tab while any holder runs, so it does not
 * keep same-tab writers out of each other's read → CAS window. This queue does.
 * Work inside must never wait for another wallet-secrets write, or it deadlocks.
 */
const runWalletSecretsCriticalSection = createSerialTaskQueue()

/** Tracked from queue entry so lock/switch flows also wait for writes still queued here. */
function withWalletSecretsCriticalSection<T>(work: () => Promise<T>): Promise<T> {
  return withWalletSecretsWriterLock(() =>
    trackWalletSecretsWrite(runWalletSecretsCriticalSection(work)),
  )
}

/** Encrypted blob shape for reading/writing without decryption (used by descriptor-wallet-manager with crypto worker). */
export interface EncryptedWalletSecretsBlob {
  ciphertext: Uint8Array
  iv: Uint8Array
  salt: Uint8Array
  /** Argon2id PHC parameter prefix; see `kdf-phc-constants.ts`. */
  kdfPhc: string
}

/** Encrypted wallet row: payload ciphertext (WalletSecretsPayload JSON) and separate mnemonic ciphertext. */
export interface SplitWalletSecretsEncryptedBlobs {
  payload: EncryptedWalletSecretsBlob
  mnemonic: EncryptedWalletSecretsBlob
}

export interface SplitWalletSecretsEncryptedWithRevision
  extends SplitWalletSecretsEncryptedBlobs {
  revision: number
}

export const WALLET_SECRETS_CAS_MAX_RETRIES = 8

export type UpdateWalletSecretsPayloadWithRetryInput = {
  walletDb: Kysely<Database>
  walletId: number
  transform: (
    payload: WalletSecretsPayload,
  ) => WalletSecretsPayload | Promise<WalletSecretsPayload>
  maxRetries?: number
  /**
   * Runs in the same transaction as a successful CAS write. If it throws, the
   * payload write rolls back too and the error propagates without a retry.
   */
  writeAlongsideInTransaction?: (transaction: Kysely<Database>) => Promise<void>
}

export type UpdateWalletSecretsEncryptedPayloadWithRetryInput = {
  walletDb: Kysely<Database>
  walletId: number
  /**
   * Maps the current payload ciphertext to the next one.
   * `null` means this attempt does not write and does not bump `revision`.
   */
  transform: (
    payload: EncryptedWalletSecretsBlob,
  ) =>
    | EncryptedWalletSecretsBlob
    | null
    | Promise<EncryptedWalletSecretsBlob | null>
  maxRetries?: number
  /**
   * Runs in the same transaction as a successful CAS write. If it throws, the
   * payload write rolls back too and the error propagates without a retry.
   */
  writeAlongsideInTransaction?: (transaction: Kysely<Database>) => Promise<void>
}

function rowToPayloadBlob(walletSecretsRow: {
  encrypted_data: Uint8Array
  iv: Uint8Array
  salt: Uint8Array
  kdf_phc: string
}): EncryptedWalletSecretsBlob {
  return {
    ciphertext: walletSecretsRow.encrypted_data,
    iv: walletSecretsRow.iv,
    salt: walletSecretsRow.salt,
    kdfPhc: walletSecretsRow.kdf_phc,
  }
}

function rowToMnemonicBlob(walletSecretsRow: {
  wallet_id: number
  mnemonic_encrypted_data: Uint8Array
  mnemonic_iv: Uint8Array
  mnemonic_salt: Uint8Array
  mnemonic_kdf_phc: string
}): EncryptedWalletSecretsBlob {
  return {
    ciphertext: walletSecretsRow.mnemonic_encrypted_data,
    iv: walletSecretsRow.mnemonic_iv,
    salt: walletSecretsRow.mnemonic_salt,
    kdfPhc: walletSecretsRow.mnemonic_kdf_phc,
  }
}

/** Reads encrypted wallet secrets for a wallet (no decryption). Requires split payload + mnemonic columns. */
export async function getWalletSecretsEncrypted(
  walletDb: Kysely<Database>,
  walletId: number
): Promise<SplitWalletSecretsEncryptedBlobs> {
  const withRevision = await getWalletSecretsEncryptedWithRevision(walletDb, walletId)
  return {
    payload: withRevision.payload,
    mnemonic: withRevision.mnemonic,
  }
}

/** Reads encrypted wallet secrets plus optimistic-concurrency revision (no decryption). */
export async function getWalletSecretsEncryptedWithRevision(
  walletDb: Kysely<Database>,
  walletId: number
): Promise<SplitWalletSecretsEncryptedWithRevision> {
  const walletSecretsRow = await walletDb
    .selectFrom('wallet_secrets')
    .select([
      'wallet_id',
      'revision',
      'encrypted_data',
      'iv',
      'salt',
      'kdf_phc',
      'mnemonic_encrypted_data',
      'mnemonic_iv',
      'mnemonic_salt',
      'mnemonic_kdf_phc',
    ])
    .where('wallet_id', '=', walletId)
    .executeTakeFirst()

  if (!walletSecretsRow) {
    throw new Error(`Wallet secrets for wallet ${walletId} not found`)
  }

  return {
    payload: rowToPayloadBlob(walletSecretsRow),
    mnemonic: rowToMnemonicBlob(walletSecretsRow),
    revision: walletSecretsRow.revision,
  }
}

export type PutSplitWalletSecretsEncryptedInput = {
  payload: EncryptedWalletSecretsBlob
  /** When set, updates mnemonic columns; omit to leave them unchanged (payload-only update). */
  mnemonic?: EncryptedWalletSecretsBlob
}

/**
 * Writes encrypted split blobs. When `mnemonic` is omitted, mnemonic columns are not updated.
 */
export async function putSplitWalletSecretsEncrypted(
  walletDb: Kysely<Database>,
  walletId: number,
  blobs: PutSplitWalletSecretsEncryptedInput,
): Promise<void> {
  return withWalletSecretsWriterLock(async () => {
    await assertWalletExists(walletDb, walletId)

  const now = new Date().toISOString()
  const kdfPhc = blobs.payload.kdfPhc
  const existing = await walletDb
    .selectFrom('wallet_secrets')
    .select(['wallet_secrets_id', 'revision'])
    .where('wallet_id', '=', walletId)
    .executeTakeFirst()

  const baseSet = {
    encrypted_data: blobs.payload.ciphertext,
    iv: blobs.payload.iv,
    salt: blobs.payload.salt,
    kdf_phc: kdfPhc,
    updated_at: now,
  }

  const mnemonicSet =
    blobs.mnemonic !== undefined
      ? {
          mnemonic_encrypted_data: blobs.mnemonic.ciphertext,
          mnemonic_iv: blobs.mnemonic.iv,
          mnemonic_salt: blobs.mnemonic.salt,
          mnemonic_kdf_phc: blobs.mnemonic.kdfPhc,
        }
      : {}

  if (existing) {
    await walletDb
      .updateTable('wallet_secrets')
      .set({
        ...baseSet,
        ...mnemonicSet,
        revision: sql<number>`revision + 1`,
      })
      .where('wallet_secrets_id', '=', existing.wallet_secrets_id)
      .execute()
  } else {
    if (blobs.mnemonic === undefined) {
      throw new Error('New wallet secrets row requires both payload and mnemonic ciphertexts')
    }
    const mnemonicBlob = blobs.mnemonic
    await walletDb
      .insertInto('wallet_secrets')
      .values({
        wallet_id: walletId,
        revision: 0,
        encrypted_data: blobs.payload.ciphertext,
        iv: blobs.payload.iv,
        salt: blobs.payload.salt,
        kdf_phc: kdfPhc,
        mnemonic_encrypted_data: mnemonicBlob.ciphertext,
        mnemonic_iv: mnemonicBlob.iv,
        mnemonic_salt: mnemonicBlob.salt,
        mnemonic_kdf_phc: mnemonicBlob.kdfPhc,
        created_at: now,
        updated_at: now,
      })
      .execute()
  }
  })
}

/**
 * CAS update for encrypted split blobs.
 * Returns true when updated, false when revision mismatch (concurrent writer won).
 */
export async function putSplitWalletSecretsEncryptedIfRevisionMatches(
  walletDb: Kysely<Database>,
  walletId: number,
  blobs: PutSplitWalletSecretsEncryptedInput,
  expectedRevision: number,
): Promise<boolean> {
  await assertWalletExists(walletDb, walletId)
  const now = new Date().toISOString()
  const kdfPhc = blobs.payload.kdfPhc
  const baseSet = {
    encrypted_data: blobs.payload.ciphertext,
    iv: blobs.payload.iv,
    salt: blobs.payload.salt,
    kdf_phc: kdfPhc,
    updated_at: now,
    revision: sql<number>`revision + 1`,
  }
  const mnemonicSet =
    blobs.mnemonic !== undefined
      ? {
          mnemonic_encrypted_data: blobs.mnemonic.ciphertext,
          mnemonic_iv: blobs.mnemonic.iv,
          mnemonic_salt: blobs.mnemonic.salt,
          mnemonic_kdf_phc: blobs.mnemonic.kdfPhc,
        }
      : {}

  const updateResult = await walletDb
    .updateTable('wallet_secrets')
    .set({ ...baseSet, ...mnemonicSet })
    .where('wallet_id', '=', walletId)
    .where('revision', '=', expectedRevision)
    .executeTakeFirst()
  return Number(updateResult.numUpdatedRows) === 1
}

function logWalletSecretsConflictRetry(attempt: number, maxRetries: number): void {
  if (import.meta.env.DEV) {
    console.debug('[wallet-persistence] CAS conflict; retrying', {
      attempt,
      maxRetries,
    })
  }
}

function walletSecretsConflictError(maxRetries: number): Error {
  return new Error(
    `Failed to update encrypted wallet secrets after ${maxRetries} CAS retries`,
  )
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
    const payloadPlaintext = await decryptData(current.payload)
    const payload = parseWalletPayloadJson(payloadPlaintext)
    const nextPayload = await transform(payload)
    const encryptedPayload = await encryptData(JSON.stringify(nextPayload))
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
    logWalletSecretsConflictRetry(attempt, maxRetries)
  }
  throw walletSecretsConflictError(maxRetries)
}

function putPayloadAndWriteAlongsideIfRevisionMatches(params: {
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

export function updateWalletSecretsPayloadWithRetry(
  input: UpdateWalletSecretsPayloadWithRetryInput,
): Promise<void> {
  return withWalletSecretsCriticalSection(() => updateWalletSecretsPayloadWithRetryImpl(input))
}

async function updateWalletSecretsEncryptedPayloadWithRetryImpl({
  walletDb,
  walletId,
  transform,
  maxRetries = WALLET_SECRETS_CAS_MAX_RETRIES,
  writeAlongsideInTransaction,
}: UpdateWalletSecretsEncryptedPayloadWithRetryInput): Promise<void> {

  for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
    const current = await getWalletSecretsEncryptedWithRevision(walletDb, walletId)
    const nextPayload = await transform(current.payload)
    if (nextPayload == null) return
    const updated = writeAlongsideInTransaction
      ? await putPayloadAndWriteAlongsideIfRevisionMatches({
          walletDb,
          walletId,
          blobs: { payload: nextPayload },
          expectedRevision: current.revision,
          writeAlongsideInTransaction,
        })
      : await putSplitWalletSecretsEncryptedIfRevisionMatches(
          walletDb,
          walletId,
          { payload: nextPayload },
          current.revision,
        )
    if (updated) return
    logWalletSecretsConflictRetry(attempt, maxRetries)
  }
  throw walletSecretsConflictError(maxRetries)
}

export function updateWalletSecretsEncryptedPayloadWithRetry(
  input: UpdateWalletSecretsEncryptedPayloadWithRetryInput,
): Promise<void> {
  return withWalletSecretsCriticalSection(() =>
    updateWalletSecretsEncryptedPayloadWithRetryImpl(input),
  )
}

/**
 * Inserts a wallet row via the given callback, then persists encrypted secrets (split format)
 * and all wallet data migration markers in one transaction. A wallet left without markers
 * would be migrated on the next unlock, relabeling its public Signet rows.
 */
export async function persistNewWalletWithSecrets(params: {
  walletDb: Kysely<Database>
  insertWalletRow: () => Promise<number>
  encryptedBlobs: SplitWalletSecretsEncryptedBlobs
  putSecrets?: (
    db: Kysely<Database>,
    walletId: number,
    blobs: PutSplitWalletSecretsEncryptedInput,
  ) => Promise<void>
}): Promise<number> {
  const {
    walletDb,
    insertWalletRow,
    encryptedBlobs,
    putSecrets = putSplitWalletSecretsEncrypted,
  } = params
  const walletId = await insertWalletRow()
  try {
    await withWalletSecretsWriterLock(() =>
      walletDb.transaction().execute(async (transaction) => {
        await putSecrets(transaction, walletId, {
          payload: encryptedBlobs.payload,
          mnemonic: encryptedBlobs.mnemonic,
        })
        await recordAllWalletDataMigrationsApplied(transaction, walletId)
      }),
    )
    return walletId
  } catch (err) {
    await walletDb.deleteFrom('wallets').where('wallet_id', '=', walletId).execute()
    throw err
  }
}

/**
 * Encrypts and persists wallet secrets in split format.
 */
export async function saveWalletSecrets(params: {
  walletDb: Kysely<Database>
  walletId: number
  secrets: WalletSecrets
}): Promise<void> {
  return withWalletSecretsWriterLock(async () => {
    const { walletDb, walletId, secrets } = params
    await assertWalletExists(walletDb, walletId)

    const payload = walletSecretsPayloadFromSecrets(secrets)
    const payloadEnc = await encryptData(JSON.stringify(payload))
    const mnemonicEnc = await encryptData(secrets.mnemonic)

    await putSplitWalletSecretsEncrypted(walletDb, walletId, {
      payload: {
        ciphertext: payloadEnc.ciphertext,
        iv: payloadEnc.iv,
        salt: payloadEnc.salt,
        kdfPhc: payloadEnc.kdfPhc,
      },
      mnemonic: {
        ciphertext: mnemonicEnc.ciphertext,
        iv: mnemonicEnc.iv,
        salt: mnemonicEnc.salt,
        kdfPhc: mnemonicEnc.kdfPhc,
      },
    })
  })
}

/**
 * Loads and decrypts wallet payload only (no mnemonic). Requires split-format row.
 */
export async function loadWalletSecretsPayload(
  walletDb: Kysely<Database>,
  walletId: number,
): Promise<WalletSecretsPayload> {
  const walletSecretsRow = await walletDb
    .selectFrom('wallet_secrets')
    .select([
      'wallet_id',
      'encrypted_data',
      'iv',
      'salt',
      'kdf_phc',
      'mnemonic_encrypted_data',
      'mnemonic_iv',
      'mnemonic_salt',
      'mnemonic_kdf_phc',
    ])
    .where('wallet_id', '=', walletId)
    .executeTakeFirst()

  if (!walletSecretsRow) {
    throw new Error(`Wallet secrets for wallet ${walletId} not found`)
  }
  rowToMnemonicBlob(walletSecretsRow)

  const plaintext = await decryptData({
    ciphertext: walletSecretsRow.encrypted_data,
    iv: walletSecretsRow.iv,
    salt: walletSecretsRow.salt,
    kdfPhc: walletSecretsRow.kdf_phc,
  })
  return parseWalletPayloadJson(plaintext)
}

/**
 * Loads and decrypts wallet secrets from the `wallet_secrets` table.
 */
export async function loadWalletSecrets(
  walletDb: Kysely<Database>,
  walletId: number,
): Promise<WalletSecrets> {
  const walletSecretsRow = await walletDb
    .selectFrom('wallet_secrets')
    .select([
      'encrypted_data',
      'iv',
      'salt',
      'kdf_phc',
      'mnemonic_encrypted_data',
      'mnemonic_iv',
      'mnemonic_salt',
      'mnemonic_kdf_phc',
    ])
    .where('wallet_id', '=', walletId)
    .executeTakeFirst()

  if (!walletSecretsRow) {
    throw new Error(`Wallet secrets for wallet ${walletId} not found`)
  }
  const mnemonicBlob = rowToMnemonicBlob({
    wallet_id: walletId,
    mnemonic_encrypted_data: walletSecretsRow.mnemonic_encrypted_data,
    mnemonic_iv: walletSecretsRow.mnemonic_iv,
    mnemonic_salt: walletSecretsRow.mnemonic_salt,
    mnemonic_kdf_phc: walletSecretsRow.mnemonic_kdf_phc,
  })

  const payloadPlaintext = await decryptData({
    ciphertext: walletSecretsRow.encrypted_data,
    iv: walletSecretsRow.iv,
    salt: walletSecretsRow.salt,
    kdfPhc: walletSecretsRow.kdf_phc,
  })
  const mnemonicPlaintext = await decryptData({
    ciphertext: mnemonicBlob.ciphertext,
    iv: mnemonicBlob.iv,
    salt: mnemonicBlob.salt,
    kdfPhc: mnemonicBlob.kdfPhc,
  })
  const payload = parseWalletPayloadJson(payloadPlaintext)
  return assembleWalletSecrets(mnemonicPlaintext, payload)
}

/** One-shot decrypt for change-password when no active wallet secrets session. */
export async function loadWalletSecretsWithPassword(
  walletDb: Kysely<Database>,
  password: string,
  walletId: number,
): Promise<WalletSecrets> {
  const walletSecretsRow = await walletDb
    .selectFrom('wallet_secrets')
    .select([
      'encrypted_data',
      'iv',
      'salt',
      'kdf_phc',
      'mnemonic_encrypted_data',
      'mnemonic_iv',
      'mnemonic_salt',
      'mnemonic_kdf_phc',
    ])
    .where('wallet_id', '=', walletId)
    .executeTakeFirst()

  if (!walletSecretsRow) {
    throw new Error(`Wallet secrets for wallet ${walletId} not found`)
  }
  const mnemonicBlob = rowToMnemonicBlob({
    wallet_id: walletId,
    mnemonic_encrypted_data: walletSecretsRow.mnemonic_encrypted_data,
    mnemonic_iv: walletSecretsRow.mnemonic_iv,
    mnemonic_salt: walletSecretsRow.mnemonic_salt,
    mnemonic_kdf_phc: walletSecretsRow.mnemonic_kdf_phc,
  })

  const payloadPlaintext = await decryptDataWithPassword(password, {
    ciphertext: walletSecretsRow.encrypted_data,
    iv: walletSecretsRow.iv,
    salt: walletSecretsRow.salt,
    kdfPhc: walletSecretsRow.kdf_phc,
  })
  const mnemonicPlaintext = await decryptDataWithPassword(password, {
    ciphertext: mnemonicBlob.ciphertext,
    iv: mnemonicBlob.iv,
    salt: mnemonicBlob.salt,
    kdfPhc: mnemonicBlob.kdfPhc,
  })
  const payload = parseWalletPayloadJson(payloadPlaintext)
  return assembleWalletSecrets(mnemonicPlaintext, payload)
}

/**
 * Deletes encrypted wallet secrets from the `wallet_secrets` table.
 */
export async function deleteWalletSecrets(
  walletDb: Kysely<Database>,
  walletId: number,
): Promise<void> {
  await walletDb.deleteFrom('wallet_secrets').where('wallet_id', '=', walletId).execute()
}

/**
 * Removes encrypted secrets, data migration markers, and the wallet row
 * (including `no_mnemonic_backup` on `wallets`).
 */
export async function deleteWalletCompletely(
  walletDb: Kysely<Database>,
  walletId: number,
): Promise<void> {
  await deleteWalletSecrets(walletDb, walletId)
  await deleteWalletDataMigrationMarkers(walletDb, walletId)
  await walletDb.deleteFrom('wallets').where('wallet_id', '=', walletId).execute()
}

export async function listWalletIdsWithSecrets(
  walletDb: Kysely<Database>,
): Promise<number[]> {
  const rows = await walletDb
    .selectFrom('wallet_secrets')
    .select('wallet_id')
    .orderBy('wallet_id', 'asc')
    .execute()
  return rows.map((row) => row.wallet_id)
}

/** Mnemonic ciphertext for every wallet that has secrets, ordered by wallet id. Does not decrypt. */
export async function listEncryptedWalletMnemonics(
  walletDb: Kysely<Database>,
): Promise<EncryptedMnemonicForWallet[]> {
  const rows = await walletDb
    .selectFrom('wallet_secrets')
    .select([
      'wallet_id',
      'mnemonic_encrypted_data',
      'mnemonic_iv',
      'mnemonic_salt',
      'mnemonic_kdf_phc',
    ])
    .orderBy('wallet_id', 'asc')
    .execute()

  return rows.map((walletSecretsRow) => ({
    walletId: walletSecretsRow.wallet_id,
    mnemonic: rowToMnemonicBlob({
      wallet_id: walletSecretsRow.wallet_id,
      mnemonic_encrypted_data: walletSecretsRow.mnemonic_encrypted_data,
      mnemonic_iv: walletSecretsRow.mnemonic_iv,
      mnemonic_salt: walletSecretsRow.mnemonic_salt,
      mnemonic_kdf_phc: walletSecretsRow.mnemonic_kdf_phc,
    }),
  }))
}

type ReencryptAllWalletSecretsParams = {
  walletDb: Kysely<Database>
  oldPassword: string
  newPassword: string
  /**
   * Runs inside the same critical section right after the write, typically to move the
   * secrets session to the new password. Payload updates queued meanwhile run only after
   * it, so they read and write with the new password instead of being overwritten.
   * Must not wait for another wallet-secrets write, or it deadlocks.
   */
  afterReencrypt?: () => Promise<void>
}

export function reencryptAllWalletSecretsWithNewPassword(
  params: ReencryptAllWalletSecretsParams,
): Promise<void> {
  return withWalletSecretsCriticalSection(async () => {
    await reencryptAllWalletSecretsWithNewPasswordImpl(params)
    await params.afterReencrypt?.()
  })
}

async function reencryptAllWalletSecretsWithNewPasswordImpl(
  params: ReencryptAllWalletSecretsParams,
): Promise<void> {
  const { walletDb, oldPassword, newPassword } = params

  const walletIds = await listWalletIdsWithSecrets(walletDb)
  if (walletIds.length === 0) {
    throw new Error('No wallet secrets to re-encrypt')
  }

  const ciphertextRows: SplitSecretsCiphertextRow[] = []
  for (const walletId of walletIds) {
    const encrypted = await getWalletSecretsEncrypted(walletDb, walletId)
    ciphertextRows.push({
      walletId,
      payload: encrypted.payload,
      mnemonic: encrypted.mnemonic,
    })
  }
  const rewrapped = await reencryptSplitSecrets(oldPassword, newPassword, ciphertextRows)

  await walletDb.transaction().execute(async (kyselyTransaction) => {
    for (const { walletId, payload, mnemonic } of rewrapped) {
      await putSplitWalletSecretsEncrypted(kyselyTransaction, walletId, {
        payload,
        mnemonic,
      })
    }
  })
}

async function assertWalletExists(walletDb: Kysely<Database>, walletId: number): Promise<void> {
  const wallet = await walletDb
    .selectFrom('wallets')
    .select('wallet_id')
    .where('wallet_id', '=', walletId)
    .executeTakeFirst()

  if (!wallet) {
    throw new Error(`Wallet with id ${walletId} not found`)
  }
}
