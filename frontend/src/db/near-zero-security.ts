import type { Kysely } from 'kysely'
import type { Database } from './schema'
import type { EncryptedBlob } from '@/lib/shared/encrypted-blob-types'
import { base64ToBytes, bytesToBase64 } from '@/lib/shared/base64-bytes'
import {
  encryptDataWithPassword,
  passwordOpensCiphertext,
  sessionOpensCiphertext,
  unwrapNearZeroSessionSecret,
} from './encryption'
import {
  encodeNearZeroSessionSecret,
  NEAR_ZERO_SESSION_SECRET_BYTES,
  NEAR_ZERO_WRAPPER_PASSWORD,
} from '@/workers/near-zero-session-secret'
import {
  getWalletSecretsEncrypted,
  listWalletIdsWithSecrets,
  reencryptAllWalletSecretsWithNewPassword,
} from './wallet-persistence'
import { useNearZeroSecurityStore } from '@/stores/nearZeroSecurityStore'
import { refreshActiveWalletSigningContextAfterPasswordChange } from '@/lib/wallet/refresh-active-wallet-signing-context'
import {
  beginWalletSecretsSession,
  endWalletSecretsSessionReliably,
  isWalletSecretsSessionActive,
  replaceWalletSecretsSession,
} from '@/lib/wallet/wallet-secrets-session'

export { NEAR_ZERO_WRAPPER_PASSWORD } from '@/workers/near-zero-session-secret'

export const NEAR_ZERO_SETTINGS_KEY_ACTIVE = 'near_zero_security_active'
export const NEAR_ZERO_SETTINGS_KEY_WRAPPED = 'near_zero_wrapped_session_secret'

export function serializeEncryptedBlobForSettings(blob: EncryptedBlob): string {
  return JSON.stringify({
    ciphertext: bytesToBase64(blob.ciphertext),
    iv: bytesToBase64(blob.iv),
    salt: bytesToBase64(blob.salt),
    kdfPhc: blob.kdfPhc,
  })
}

export function deserializeEncryptedBlobFromSettings(json: string): EncryptedBlob {
  const parsedBlob = JSON.parse(json) as Record<string, unknown>
  const { ciphertext, iv, salt, kdfPhc } = parsedBlob
  if (typeof ciphertext !== 'string' || typeof iv !== 'string' || typeof salt !== 'string') {
    throw new Error('Settings encrypted blob is missing ciphertext, iv, or salt')
  }
  if (typeof kdfPhc !== 'string' || kdfPhc.length === 0) {
    throw new Error('Settings encrypted blob is missing kdfPhc')
  }
  return {
    ciphertext: base64ToBytes(ciphertext),
    iv: base64ToBytes(iv),
    salt: base64ToBytes(salt),
    kdfPhc,
  }
}

function generateRandomSessionSecret(): string {
  const bytes = new Uint8Array(NEAR_ZERO_SESSION_SECRET_BYTES)
  crypto.getRandomValues(bytes)
  return encodeNearZeroSessionSecret(bytes)
}

async function upsertSetting(
  walletDb: Kysely<Database>,
  key: string,
  value: string,
): Promise<void> {
  await walletDb
    .insertInto('settings')
    .values({ key, value })
    .onConflict((oc) => oc.column('key').doUpdateSet({ value }))
    .execute()
}

async function deleteSetting(walletDb: Kysely<Database>, key: string): Promise<void> {
  await walletDb.deleteFrom('settings').where('key', '=', key).execute()
}

async function readNearZeroWrappedSessionSetting(
  walletDb: Kysely<Database>,
): Promise<string | null> {
  const row = await walletDb
    .selectFrom('settings')
    .select('value')
    .where('key', '=', NEAR_ZERO_SETTINGS_KEY_WRAPPED)
    .executeTakeFirst()
  return row?.value || null
}

/** Returns the stored wrapper ciphertext, without reading the session secret. */
export async function readNearZeroWrappedSessionSecret(
  walletDb: Kysely<Database>,
): Promise<EncryptedBlob | null> {
  const wrapped = await readNearZeroWrappedSessionSetting(walletDb)
  return wrapped == null ? null : deserializeEncryptedBlobFromSettings(wrapped)
}

/**
 * Creates a random session secret, wraps it with {@link NEAR_ZERO_WRAPPER_PASSWORD},
 * persists to settings, loads it into the session store, and marks near-zero mode active.
 */
export async function generateAndPersistNearZeroSession(
  walletDb: Kysely<Database>,
): Promise<void> {
  const sessionSecret = generateRandomSessionSecret()
  const wrapped = await encryptDataWithPassword(NEAR_ZERO_WRAPPER_PASSWORD, sessionSecret)
  const serialized = serializeEncryptedBlobForSettings(wrapped)

  await upsertSetting(walletDb, NEAR_ZERO_SETTINGS_KEY_ACTIVE, '1')
  await upsertSetting(walletDb, NEAR_ZERO_SETTINGS_KEY_WRAPPED, serialized)

  await beginWalletSecretsSession(sessionSecret)
  useNearZeroSecurityStore.getState().setNearZeroSecurityActive(true)
}

async function firstWalletSecretsPayloadBlob(
  walletDb: Kysely<Database>,
): Promise<EncryptedBlob | null> {
  const walletIds = await listWalletIdsWithSecrets(walletDb)
  const firstWalletId = walletIds[0]
  if (firstWalletId == null) return null
  const encrypted = await getWalletSecretsEncrypted(walletDb, firstWalletId)
  return {
    ciphertext: encrypted.payload.ciphertext,
    iv: encrypted.payload.iv,
    salt: encrypted.payload.salt,
    kdfPhc: encrypted.payload.kdfPhc,
  }
}

async function firstWalletSecretsPayloadOpensWith(
  walletDb: Kysely<Database>,
  opensPayload: (payloadBlob: EncryptedBlob) => Promise<boolean>,
): Promise<boolean> {
  const payloadBlob = await firstWalletSecretsPayloadBlob(walletDb)
  if (payloadBlob == null) return true
  return opensPayload(payloadBlob)
}

async function passwordDecryptsFirstWalletSecretsPayload(
  walletDb: Kysely<Database>,
  password: string,
): Promise<boolean> {
  return firstWalletSecretsPayloadOpensWith(walletDb, (payloadBlob) =>
    passwordOpensCiphertext(password, payloadBlob),
  )
}

async function activeSessionDecryptsFirstWalletSecretsPayload(
  walletDb: Kysely<Database>,
): Promise<boolean> {
  return firstWalletSecretsPayloadOpensWith(walletDb, (payloadBlob) =>
    sessionOpensCiphertext(payloadBlob),
  )
}

async function wrappedSecretOpensExistingWalletSecrets(
  walletDb: Kysely<Database>,
  wrappedSettingsJson: string,
): Promise<boolean> {
  try {
    const blob = deserializeEncryptedBlobFromSettings(wrappedSettingsJson)
    const nearZeroSessionSecret = await unwrapNearZeroSessionSecret(blob)
    return passwordDecryptsFirstWalletSecretsPayload(walletDb, nearZeroSessionSecret)
  } catch {
    return false
  }
}

async function endSecretsSessionAfterNearZeroMismatch(): Promise<void> {
  try {
    if (await isWalletSecretsSessionActive()) {
      await endWalletSecretsSessionReliably()
    }
  } catch (endSessionError) {
    console.error(
      'Failed to end secrets session after near-zero wrap/wallet mismatch:',
      endSessionError,
    )
  }
}

/**
 * If near-zero mode is stored in the DB, unwraps the session secret and puts it in the
 * encryption worker. UI and wallet operations must call
 * `restoreNearZeroSecretsSessionForOperation` instead of this primitive.
 * @returns true if a session password was loaded from near-zero settings
 */
export async function tryLoadNearZeroSessionIntoMemory(
  walletDb: Kysely<Database>,
): Promise<boolean> {
  const activeRow = await walletDb
    .selectFrom('settings')
    .select('value')
    .where('key', '=', NEAR_ZERO_SETTINGS_KEY_ACTIVE)
    .executeTakeFirst()

  if (activeRow?.value !== '1') {
    useNearZeroSecurityStore.getState().setNearZeroSecurityActive(false)
    return false
  }

  const wrappedSettingsJson = await readNearZeroWrappedSessionSetting(walletDb)
  if (wrappedSettingsJson == null) {
    useNearZeroSecurityStore.getState().setNearZeroSecurityActive(false)
    return false
  }

  // After first-run opt-in the session is already live. A second begin throws
  // "already active" and must not clear the in-memory near-zero flag.
  // After lock the encryption worker may still be restarting; treat probe errors
  // as "not active" so unwrap + begin can run.
  let secretsSessionAlreadyActive: boolean
  try {
    secretsSessionAlreadyActive = await isWalletSecretsSessionActive()
  } catch {
    secretsSessionAlreadyActive = false
  }

  let endedSessionBecauseWalletSecretsMismatch = false
  if (secretsSessionAlreadyActive) {
    // This decrypt check is reliable because:
    // 1. After an app password is chosen, reverting to near-zero is impossible.
    // 2. Whole-wallet export is only possible with an app password, so a backup
    //    cannot carry wrap-encrypted wallet_secrets into another install.
    if (await activeSessionDecryptsFirstWalletSecretsPayload(walletDb)) {
      // Reuse the live session only when it is the near-zero wrap secret.
      // A user-password session that still opens wallets while leftover
      // near-zero rows exist must not skip the seed-phrase password prompt.
      if (await wrappedSecretOpensExistingWalletSecrets(walletDb, wrappedSettingsJson)) {
        useNearZeroSecurityStore.getState().setNearZeroSecurityActive(true)
        return true
      }
      useNearZeroSecurityStore.getState().setNearZeroSecurityActive(false)
      return false
    }
    await endSecretsSessionAfterNearZeroMismatch()
    endedSessionBecauseWalletSecretsMismatch = true
  }

  try {
    const blob = deserializeEncryptedBlobFromSettings(wrappedSettingsJson)
    const decryptedSessionSecret = await unwrapNearZeroSessionSecret(blob)
    if (!(await passwordDecryptsFirstWalletSecretsPayload(walletDb, decryptedSessionSecret))) {
      await endSecretsSessionAfterNearZeroMismatch()
      useNearZeroSecurityStore.getState().setNearZeroSecurityActive(false)
      return false
    }
    await beginWalletSecretsSession(decryptedSessionSecret)
    useNearZeroSecurityStore.getState().setNearZeroSecurityActive(true)
    return true
  } catch (restoreError) {
    // Settings still say near-zero is on. Clearing the flag would re-arm idle auto-lock
    // and show the password dialog until the next successful restore.
    console.error('Near-zero session restore failed:', restoreError)
    useNearZeroSecurityStore.getState().setNearZeroSecurityActive(
      !endedSessionBecauseWalletSecretsMismatch,
    )
    return false
  }
}

/** Removes near-zero settings rows and clears the in-memory near-zero flag (does not clear session password). */
export async function clearNearZeroSecuritySettings(
  walletDb: Kysely<Database>,
): Promise<void> {
  await deleteSetting(walletDb, NEAR_ZERO_SETTINGS_KEY_ACTIVE)
  await deleteSetting(walletDb, NEAR_ZERO_SETTINGS_KEY_WRAPPED)
  useNearZeroSecurityStore.getState().setNearZeroSecurityActive(false)
}

/** Read-only check for tests / diagnostics (does not touch session store). */
export async function isNearZeroSecurityConfiguredInDb(
  walletDb: Kysely<Database>,
): Promise<boolean> {
  const activeRow = await walletDb
    .selectFrom('settings')
    .select('value')
    .where('key', '=', NEAR_ZERO_SETTINGS_KEY_ACTIVE)
    .executeTakeFirst()
  return activeRow?.value === '1'
}

/** Syncs the in-memory near-zero flag from SQLite without restoring the secrets session. */
export async function syncNearZeroSecurityActiveFlagFromDb(
  walletDb: Kysely<Database>,
): Promise<void> {
  const configured = await isNearZeroSecurityConfiguredInDb(walletDb)
  useNearZeroSecurityStore.getState().setNearZeroSecurityActive(configured)
}

/**
 * Re-encrypts all wallet secrets with the user-chosen password (when present), updates session,
 * and removes near-zero settings. Safe when there are no wallets yet (only session + flags change).
 */
export async function upgradeNearZeroToUserPassword(params: {
  walletDb: Kysely<Database>
  newPassword: string
}): Promise<void> {
  const { walletDb, newPassword } = params
  const ids = await listWalletIdsWithSecrets(walletDb)
  if (ids.length > 0) {
    const wrappedBlob = await readNearZeroWrappedSessionSecret(walletDb)
    if (wrappedBlob == null) {
      throw new Error('Near-zero wrapped session secret is missing')
    }
    const nearZeroSessionSecret = await unwrapNearZeroSessionSecret(wrappedBlob)
    await reencryptAllWalletSecretsWithNewPassword({
      walletDb,
      oldPassword: nearZeroSessionSecret,
      newPassword,
      afterReencrypt: () => refreshActiveWalletSigningContextAfterPasswordChange(newPassword),
    })
  } else {
    await replaceWalletSecretsSession(newPassword)
  }
  await clearNearZeroSecuritySettings(walletDb)
}
