import { describe, expect, it } from 'vitest'
import { getMockEncryptionWorker } from './mock-encryption-worker'

describe('mock encryption worker key derivation', () => {
  it('deriveKeyBytes returns 32 bytes', async () => {
    const salt = new Uint8Array(16).fill(1)
    const key = await getMockEncryptionWorker().deriveKeyBytes('test-password', salt, 'phc')
    expect(key).toBeInstanceOf(Uint8Array)
    expect(key.length).toBe(32)
  })
})
