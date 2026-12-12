import { beforeEach, describe, it, expect, vi } from 'vitest'

/**
 * Frontend encryption tests using a mock encryption worker (PBKDF2 + AES-GCM) for fast execution.
 *
 * IMPORTANT: The mock uses PBKDF2 as a stand-in for Argon2id KDF.
 * The actual Argon2id algorithm is tested in the Rust bitcoin-codex-encryption crate.
 *
 * These tests validate:
 * - AES-256-GCM encryption/decryption correctness
 * - Proper IV and salt generation and handling
 * - Error handling for corrupted data and wrong passwords
 * - Integration between encryption.ts and the encryption worker API
 * - Round-trip encryption with various data types
 */
vi.mock('@/workers/encryption-factory', async () => {
  const { getMockEncryptionWorker } = await import('./mock-encryption-worker')
  return {
    getEncryptionWorker: () => getMockEncryptionWorker(),
  }
})

import { TEST_MNEMONIC_12 } from '@/test-utils/test-providers'
import * as pageEncryption from '../encryption'
import { encryptData, encryptDataWithPassword } from '../encryption'
import { beginWalletSecretsSession, endWalletSecretsSession } from '@/lib/wallet/wallet-secrets-session'
import { getMockEncryptionWorker, resetMockEncryptionWorkerSession } from './mock-encryption-worker'

describe('Encryption with Argon2id + AES-GCM', () => {
  const password = 'super-secret-password-123'
  const plaintext = JSON.stringify({
    mnemonic: TEST_MNEMONIC_12,
    descriptors: { external: "wpkh([...]/84'/0'/0'/0/*)", internal: "wpkh([...]/84'/0'/0'/1/*)" },
    changeSet: '{"network":"signet","last_reveal":{"0":5}}',
  })

  beforeEach(async () => {
    resetMockEncryptionWorkerSession()
    await endWalletSecretsSession().catch(() => undefined)
    await beginWalletSecretsSession(password)
  })

  describe('encryptData', () => {
    it('returns an EncryptedBlob with ciphertext, iv, and salt', async () => {
      const result = await encryptData(plaintext)

      expect(result).toHaveProperty('ciphertext')
      expect(result.ciphertext).toBeInstanceOf(Uint8Array)
      expect(result.ciphertext.byteLength).toBeGreaterThan(0)

      expect(result).toHaveProperty('iv')
      expect(result.iv).toBeInstanceOf(Uint8Array)
      expect(result.iv.byteLength).toBe(12)

      expect(result).toHaveProperty('salt')
      expect(result.salt).toBeInstanceOf(Uint8Array)
      expect(result.salt.byteLength).toBe(16)

      expect(result).toHaveProperty('kdfPhc')
      expect(typeof result.kdfPhc).toBe('string')
      expect(result.kdfPhc.length).toBeGreaterThan(0)
    })

    it('produces different ciphertext for same plaintext due to random IV', async () => {
      const result1 = await encryptData(plaintext)
      const result2 = await encryptData(plaintext)

      expect(result1.ciphertext).not.toEqual(result2.ciphertext)
    })

    it('produces different salt for each encryption', async () => {
      const result1 = await encryptData(plaintext)
      const result2 = await encryptData(plaintext)

      expect(result1.salt).not.toEqual(result2.salt)
    })
  })

  describe('page decrypt surface', () => {
    it('does not export generic decrypt helpers', () => {
      expect(pageEncryption).not.toHaveProperty('decryptData')
      expect(pageEncryption).not.toHaveProperty('decryptDataWithPassword')
      expect(pageEncryption).not.toHaveProperty('deriveKeyBytes')
    })
  })

  describe('mock worker decrypt', () => {
    it('successfully decrypts data encrypted with the same password', async () => {
      const encrypted = await encryptData(plaintext)
      const decrypted = await getMockEncryptionWorker().decryptData(encrypted)

      expect(decrypted).toBe(plaintext)
    })

    it('throws error when decrypting with wrong password', async () => {
      const encrypted = await encryptDataWithPassword(password, plaintext)

      await expect(getMockEncryptionWorker().decryptDataWithPassword('wrong-password', encrypted))
        .rejects.toThrow()
    })

    it('throws error when ciphertext is corrupted', async () => {
      const encrypted = await encryptData(plaintext)

      const corrupted = new Uint8Array(encrypted.ciphertext)
      corrupted[0] ^= 0xFF
      encrypted.ciphertext = corrupted

      await expect(getMockEncryptionWorker().decryptData(encrypted))
        .rejects.toThrow()
    })

    it('throws error when IV is corrupted', async () => {
      const encrypted = await encryptData(plaintext)

      const corrupted = new Uint8Array(encrypted.iv)
      corrupted[0] ^= 0xFF
      encrypted.iv = corrupted

      await expect(getMockEncryptionWorker().decryptData(encrypted))
        .rejects.toThrow()
    })

    it('throws error when salt is corrupted', async () => {
      const encrypted = await encryptData(plaintext)

      const corrupted = new Uint8Array(encrypted.salt)
      corrupted[0] ^= 0xFF
      encrypted.salt = corrupted

      await expect(getMockEncryptionWorker().decryptData(encrypted))
        .rejects.toThrow()
    })
  })

  describe('round-trip encryption with various data types', () => {
    it('handles empty string', async () => {
      const encrypted = await encryptData('')
      const decrypted = await getMockEncryptionWorker().decryptData(encrypted)
      expect(decrypted).toBe('')
    })

    it('handles large JSON payload', async () => {
      const largePayload = JSON.stringify({
        mnemonic: 'word '.repeat(24).trim(),
        changeSet: JSON.stringify({ data: 'x'.repeat(10000) }),
      })

      const encrypted = await encryptData(largePayload)
      const decrypted = await getMockEncryptionWorker().decryptData(encrypted)

      expect(decrypted).toBe(largePayload)
    })

    it('handles unicode characters', async () => {
      const unicodePlaintext = '{"emoji":"🔐","chinese":"测试","arabic":"اختبار"}'

      const encrypted = await encryptData(unicodePlaintext)
      const decrypted = await getMockEncryptionWorker().decryptData(encrypted)

      expect(decrypted).toBe(unicodePlaintext)
    })
  })
})
