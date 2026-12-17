import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import type { Kysely } from 'kysely'
import type { Database } from '../schema'
import { createTestDatabase } from '../test-helpers'
import { useNearZeroSecurityStore } from '@/stores/nearZeroSecurityStore'
import { clearAutoLockTimer, startAutoLockTimer } from '@/stores/sessionStore'
import { unwrapNearZeroSessionSecret } from '../encryption'
import {
  saveWalletSecrets,
  reencryptAllWalletSecretsWithNewPassword,
} from '../wallet-persistence'
import {
  loadWalletSecrets,
  loadWalletSecretsWithPassword,
  updateWalletSecretsPayloadWithRetry,
} from './wallet-secrets-plaintext'
import { TEST_MNEMONIC_12 } from '@/test-utils/test-providers'
import { interleaveBeforeNextEncryptWithPassword } from './mock-encryption-worker'
import {
  beginWalletSecretsSession,
  endWalletSecretsSession,
  isWalletSecretsSessionActive,
} from '@/lib/wallet/wallet-secrets-session'

vi.mock('@/workers/encryption-factory', async () => {
  const { getMockEncryptionWorker } = await import('./mock-encryption-worker')
  return {
    getEncryptionWorker: () => getMockEncryptionWorker(),
  }
})

import {
  NEAR_ZERO_SETTINGS_KEY_ACTIVE,
  NEAR_ZERO_SETTINGS_KEY_WRAPPED,
  NEAR_ZERO_WRAPPER_PASSWORD,
  generateAndPersistNearZeroSession,
  tryLoadNearZeroSessionIntoMemory,
  clearNearZeroSecuritySettings,
  upgradeNearZeroToUserPassword,
  syncNearZeroSecurityActiveFlagFromDb,
  serializeEncryptedBlobForSettings,
  deserializeEncryptedBlobFromSettings,
} from '../near-zero-security'

const PARTIAL_UPGRADE_USER_PASSWORD = 'user-password-after-partial-upgrade'
const DESCRIPTOR_WALLET_WRITTEN_DURING_UPGRADE = {
  network: 'signet' as const,
  addressType: 'taproot' as const,
  accountId: 0,
  externalDescriptor: "tr([fingerprint/86'/1'/0']xpub.../0/*)",
  internalDescriptor: "tr([fingerprint/86'/1'/0']xpub.../1/*)",
  changeSet: '{"last_reveal":{"0":3}}',
  fullScanDone: true,
}

async function persistSampleWalletSecrets(
  walletDb: Kysely<Database>,
): Promise<number> {
  const insert = await walletDb
    .insertInto('wallets')
    .values({ name: 'W', created_at: new Date().toISOString() })
    .executeTakeFirstOrThrow()
  const walletId = Number(insert.insertId)
  await saveWalletSecrets({
    walletDb,
    walletId,
    secrets: {
      mnemonic: TEST_MNEMONIC_12,
      descriptorWallets: [],
      lightningNwcConnections: [],
    },
  })
  return walletId
}

async function reencryptWalletSecretsLeavingNearZeroSettings(
  walletDb: Kysely<Database>,
): Promise<void> {
  const wrappedRow = await walletDb
    .selectFrom('settings')
    .select('value')
    .where('key', '=', NEAR_ZERO_SETTINGS_KEY_WRAPPED)
    .executeTakeFirstOrThrow()
  const nearZeroSessionSecret = await unwrapNearZeroSessionSecret(
    deserializeEncryptedBlobFromSettings(wrappedRow.value),
  )
  await reencryptAllWalletSecretsWithNewPassword({
    walletDb,
    oldPassword: nearZeroSessionSecret,
    newPassword: PARTIAL_UPGRADE_USER_PASSWORD,
  })
}

describe('near-zero security', () => {
  let walletDb: Kysely<Database>

  beforeEach(async () => {
    walletDb = await createTestDatabase()
    await endWalletSecretsSession()
    useNearZeroSecurityStore.setState({ active: false })
  })

  afterEach(async () => {
    await walletDb.destroy()
  })

  it('serializeEncryptedBlobForSettings round-trips', async () => {
    const { encryptDataWithPassword } = await import('../encryption')
    const { getMockEncryptionWorker } = await import('./mock-encryption-worker')
    const blob = await encryptDataWithPassword('pw', 'hello')
    const serializedBlob = serializeEncryptedBlobForSettings(blob)
    const back = deserializeEncryptedBlobFromSettings(serializedBlob)
    const plain = await getMockEncryptionWorker().decryptDataWithPassword('pw', back)
    expect(plain).toBe('hello')
  })

  it('generateAndPersistNearZeroSession stores wrapped secret and sets session', async () => {
    await generateAndPersistNearZeroSession(walletDb)

    const active = await walletDb
      .selectFrom('settings')
      .selectAll()
      .where('key', '=', NEAR_ZERO_SETTINGS_KEY_ACTIVE)
      .executeTakeFirst()
    expect(active?.value).toBe('1')

    const wrapped = await walletDb
      .selectFrom('settings')
      .selectAll()
      .where('key', '=', NEAR_ZERO_SETTINGS_KEY_WRAPPED)
      .executeTakeFirst()
    expect(wrapped?.value).toBeTruthy()

    expect(await isWalletSecretsSessionActive()).toBe(true)
    const blob = deserializeEncryptedBlobFromSettings(wrapped!.value)
    const decrypted = await unwrapNearZeroSessionSecret(blob)
    expect(decrypted).toBeTruthy()
    expect(useNearZeroSecurityStore.getState().active).toBe(true)
  })

  it('unwrapNearZeroSessionSecret rejects a wallet payload', async () => {
    const { encryptDataWithPassword } = await import('../encryption')
    const payload = JSON.stringify({
      descriptorWallets: [],
      lightningNwcConnections: [],
    })
    const blob = await encryptDataWithPassword(NEAR_ZERO_WRAPPER_PASSWORD, payload)
    await expect(unwrapNearZeroSessionSecret(blob)).rejects.toThrow(/session secret/)
  })

  it('tryLoadNearZeroSessionIntoMemory restores session after clear', async () => {
    await generateAndPersistNearZeroSession(walletDb)
    expect(await isWalletSecretsSessionActive()).toBe(true)
    await endWalletSecretsSession()
    useNearZeroSecurityStore.setState({ active: false })

    const ok = await tryLoadNearZeroSessionIntoMemory(walletDb)
    expect(ok).toBe(true)
    expect(await isWalletSecretsSessionActive()).toBe(true)
    expect(useNearZeroSecurityStore.getState().active).toBe(true)
  })

  it('tryLoadNearZeroSessionIntoMemory returns false when not configured', async () => {
    const ok = await tryLoadNearZeroSessionIntoMemory(walletDb)
    expect(ok).toBe(false)
    expect(await isWalletSecretsSessionActive()).toBe(false)
    expect(useNearZeroSecurityStore.getState().active).toBe(false)
  })

  it('tryLoadNearZeroSessionIntoMemory keeps the in-memory flag when restore fails but settings are configured', async () => {
    await generateAndPersistNearZeroSession(walletDb)
    await endWalletSecretsSession()
    await walletDb
      .updateTable('settings')
      .set({ value: 'not-a-valid-wrapped-blob' })
      .where('key', '=', NEAR_ZERO_SETTINGS_KEY_WRAPPED)
      .execute()

    const restored = await tryLoadNearZeroSessionIntoMemory(walletDb)

    expect(restored).toBe(false)
    expect(useNearZeroSecurityStore.getState().active).toBe(true)
  })

  it('failed near-zero restore does not arm idle auto-lock', async () => {
    await generateAndPersistNearZeroSession(walletDb)
    await endWalletSecretsSession()
    await walletDb
      .updateTable('settings')
      .set({ value: 'not-a-valid-wrapped-blob' })
      .where('key', '=', NEAR_ZERO_SETTINGS_KEY_WRAPPED)
      .execute()
    await tryLoadNearZeroSessionIntoMemory(walletDb)

    vi.useFakeTimers()
    try {
      const onLock = vi.fn()
      startAutoLockTimer(onLock)
      await vi.advanceTimersByTimeAsync(15 * 60 * 1000)
      expect(onLock).not.toHaveBeenCalled()
    } finally {
      clearAutoLockTimer()
      vi.useRealTimers()
    }
  })

  it('tryLoadNearZeroSessionIntoMemory keeps mode active when a secrets session is already live', async () => {
    await generateAndPersistNearZeroSession(walletDb)
    expect(await isWalletSecretsSessionActive()).toBe(true)
    useNearZeroSecurityStore.setState({ active: false })

    const ok = await tryLoadNearZeroSessionIntoMemory(walletDb)
    expect(ok).toBe(true)
    expect(await isWalletSecretsSessionActive()).toBe(true)
    expect(useNearZeroSecurityStore.getState().active).toBe(true)
  })

  it('tryLoadNearZeroSessionIntoMemory does not treat a user-password session as near-zero when leftover wrap cannot decrypt wallets', async () => {
    await generateAndPersistNearZeroSession(walletDb)
    await persistSampleWalletSecrets(walletDb)
    await reencryptWalletSecretsLeavingNearZeroSettings(walletDb)
    await endWalletSecretsSession()
    await beginWalletSecretsSession(PARTIAL_UPGRADE_USER_PASSWORD)
    useNearZeroSecurityStore.setState({ active: true })

    const restored = await tryLoadNearZeroSessionIntoMemory(walletDb)

    expect(restored).toBe(false)
    expect(await isWalletSecretsSessionActive()).toBe(true)
    expect(useNearZeroSecurityStore.getState().active).toBe(false)
  })

  it('tryLoadNearZeroSessionIntoMemory restores when the wrap matches existing wallet secrets', async () => {
    await generateAndPersistNearZeroSession(walletDb)
    const walletId = await persistSampleWalletSecrets(walletDb)
    await endWalletSecretsSession()
    useNearZeroSecurityStore.setState({ active: false })

    const restored = await tryLoadNearZeroSessionIntoMemory(walletDb)

    expect(restored).toBe(true)
    expect(await isWalletSecretsSessionActive()).toBe(true)
    expect(useNearZeroSecurityStore.getState().active).toBe(true)
    const loaded = await loadWalletSecrets(walletDb, walletId)
    expect(loaded.mnemonic).toBe(TEST_MNEMONIC_12)
  })

  it('tryLoadNearZeroSessionIntoMemory ends the session when the wrap cannot decrypt wallet secrets', async () => {
    await generateAndPersistNearZeroSession(walletDb)
    await persistSampleWalletSecrets(walletDb)
    await reencryptWalletSecretsLeavingNearZeroSettings(walletDb)
    await endWalletSecretsSession()
    useNearZeroSecurityStore.setState({ active: true })

    const restored = await tryLoadNearZeroSessionIntoMemory(walletDb)

    expect(restored).toBe(false)
    expect(await isWalletSecretsSessionActive()).toBe(false)
    expect(useNearZeroSecurityStore.getState().active).toBe(false)
  })

  it('tryLoadNearZeroSessionIntoMemory ends a live mismatched session so a password dialog can run', async () => {
    await generateAndPersistNearZeroSession(walletDb)
    await persistSampleWalletSecrets(walletDb)
    await reencryptWalletSecretsLeavingNearZeroSettings(walletDb)
    expect(await isWalletSecretsSessionActive()).toBe(true)

    const restored = await tryLoadNearZeroSessionIntoMemory(walletDb)

    expect(restored).toBe(false)
    expect(await isWalletSecretsSessionActive()).toBe(false)
    expect(useNearZeroSecurityStore.getState().active).toBe(false)
  })

  it('upgradeNearZeroToUserPassword with no wallets sets user password and clears near-zero settings', async () => {
    await generateAndPersistNearZeroSession(walletDb)
    await upgradeNearZeroToUserPassword({
      walletDb,
      newPassword: 'user-strong-password-ok',
    })

    expect(await isWalletSecretsSessionActive()).toBe(true)
    expect(useNearZeroSecurityStore.getState().active).toBe(false)

    const activeRow = await walletDb
      .selectFrom('settings')
      .select('key')
      .where('key', '=', NEAR_ZERO_SETTINGS_KEY_ACTIVE)
      .executeTakeFirst()
    expect(activeRow).toBeUndefined()
  })

  it('upgradeNearZeroToUserPassword re-encrypts wallet secrets', async () => {
    await generateAndPersistNearZeroSession(walletDb)
    expect(await isWalletSecretsSessionActive()).toBe(true)

    const insert = await walletDb
      .insertInto('wallets')
      .values({ name: 'W', created_at: new Date().toISOString() })
      .executeTakeFirstOrThrow()
    const walletId = Number(insert.insertId)

    const sampleSecrets = {
      mnemonic: TEST_MNEMONIC_12,
      descriptorWallets: [],
      lightningNwcConnections: [],
    }
    await saveWalletSecrets({ walletDb, walletId, secrets: sampleSecrets })

    await upgradeNearZeroToUserPassword({
      walletDb,
      newPassword: 'new-user-password-xx',
    })

    const loaded = await loadWalletSecrets(walletDb, walletId)
    expect(loaded.mnemonic).toBe(TEST_MNEMONIC_12)
  })

  it('LIFE-SECRETS-01 upgradeNearZeroToUserPassword keeps a payload update requested while it ran', async () => {
    await generateAndPersistNearZeroSession(walletDb)
    const walletId = await persistSampleWalletSecrets(walletDb)

    const interleaving = interleaveBeforeNextEncryptWithPassword(() =>
      updateWalletSecretsPayloadWithRetry({
        walletDb,
        walletId,
        transform: (payload) => ({
          ...payload,
          descriptorWallets: [DESCRIPTOR_WALLET_WRITTEN_DURING_UPGRADE],
        }),
      }),
    )

    await upgradeNearZeroToUserPassword({
      walletDb,
      newPassword: PARTIAL_UPGRADE_USER_PASSWORD,
    })
    await interleaving.awaitConcurrentWrite()

    const loaded = await loadWalletSecretsWithPassword(
      walletDb,
      PARTIAL_UPGRADE_USER_PASSWORD,
      walletId,
    )
    expect(loaded.mnemonic).toBe(TEST_MNEMONIC_12)
    expect(loaded.descriptorWallets).toEqual([DESCRIPTOR_WALLET_WRITTEN_DURING_UPGRADE])
  })

  it('syncNearZeroSecurityActiveFlagFromDb sets the store from settings without starting a session', async () => {
    await generateAndPersistNearZeroSession(walletDb)
    await endWalletSecretsSession()
    useNearZeroSecurityStore.setState({ active: false })

    await syncNearZeroSecurityActiveFlagFromDb(walletDb)

    expect(useNearZeroSecurityStore.getState().active).toBe(true)
    expect(await isWalletSecretsSessionActive()).toBe(false)
  })

  it('syncNearZeroSecurityActiveFlagFromDb clears the store when not configured', async () => {
    useNearZeroSecurityStore.setState({ active: true })

    await syncNearZeroSecurityActiveFlagFromDb(walletDb)

    expect(useNearZeroSecurityStore.getState().active).toBe(false)
  })

  it('clearNearZeroSecuritySettings removes keys', async () => {
    await generateAndPersistNearZeroSession(walletDb)
    await clearNearZeroSecuritySettings(walletDb)

    const keys = await walletDb.selectFrom('settings').select('key').execute()
    expect(keys.map((k) => k.key)).not.toContain(NEAR_ZERO_SETTINGS_KEY_ACTIVE)
    expect(keys.map((k) => k.key)).not.toContain(NEAR_ZERO_SETTINGS_KEY_WRAPPED)
    expect(useNearZeroSecurityStore.getState().active).toBe(false)
  })
})
