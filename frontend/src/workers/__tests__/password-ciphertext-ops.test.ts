import { describe, expect, it } from 'vitest'
import type { EncryptedBlob } from '@/lib/shared/encrypted-blob-types'
import type { SplitSecretsCiphertextRow } from '@/workers/encryption-api'
import {
  passwordOpensCiphertext,
  reencryptSplitSecrets,
} from '@/workers/password-ciphertext-ops'

function blob(tag: number, kdfPhc = 'stored'): EncryptedBlob {
  return {
    ciphertext: new Uint8Array([tag]),
    iv: new Uint8Array([1]),
    salt: new Uint8Array([2]),
    kdfPhc,
  }
}

function row(walletId: number, payloadTag: number, mnemonicTag: number): SplitSecretsCiphertextRow {
  return {
    walletId,
    payload: blob(payloadTag),
    mnemonic: blob(mnemonicTag),
  }
}

describe('passwordOpensCiphertext', () => {
  it('returns true and discards the plaintext when decrypt succeeds', async () => {
    const seenPlaintexts: string[] = []
    const opens = await passwordOpensCiphertext('password', blob(1), async () => {
      seenPlaintexts.push('secret phrase')
      return 'secret phrase'
    })

    expect(opens).toBe(true)
    expect(seenPlaintexts).toEqual(['secret phrase'])
  })

  it('returns false when decrypt throws', async () => {
    const opens = await passwordOpensCiphertext('password', blob(1), async () => {
      throw new Error('Decryption failed: incorrect password or corrupted data')
    })

    expect(opens).toBe(false)
  })
})

describe('reencryptSplitSecrets', () => {
  it('round-trips every payload and mnemonic with the new password', async () => {
    const encryptedTags: string[] = []
    const decrypt = async (password: string, encrypted: EncryptedBlob) => {
      if (password !== 'old') throw new Error('Decryption failed')
      return `plain-${encrypted.ciphertext[0]}`
    }
    const encrypt = async (password: string, plaintext: string) => {
      encryptedTags.push(`${password}:${plaintext}`)
      return blob(encryptedTags.length, password)
    }

    const rewrapped = await reencryptSplitSecrets(
      'old',
      'new',
      [row(10, 1, 2), row(20, 3, 4)],
      decrypt,
      encrypt,
    )

    expect(encryptedTags).toEqual([
      'new:plain-1',
      'new:plain-2',
      'new:plain-3',
      'new:plain-4',
    ])
    expect(rewrapped).toEqual([
      { walletId: 10, payload: blob(1, 'new'), mnemonic: blob(2, 'new') },
      { walletId: 20, payload: blob(3, 'new'), mnemonic: blob(4, 'new') },
    ])
  })

  it('throws before encrypting anything when a password is wrong', async () => {
    const encryptedTags: string[] = []
    const decrypt = async (_password: string, encrypted: EncryptedBlob) => {
      if (encrypted.ciphertext[0] === 2) throw new Error('Decryption failed')
      return 'plain'
    }

    await expect(
      reencryptSplitSecrets(
        'wrong',
        'new',
        [row(10, 1, 2)],
        decrypt,
        async (password, plaintext) => {
          encryptedTags.push(`${password}:${plaintext}`)
          return blob(9)
        },
      ),
    ).rejects.toThrow(/Decryption failed/)
    expect(encryptedTags).toEqual([])
  })

  it('does not encrypt a later row when an earlier decrypt fails', async () => {
    const decryptedTags: number[] = []
    const encryptedTags: string[] = []
    const decrypt = async (_password: string, encrypted: EncryptedBlob) => {
      const tag = encrypted.ciphertext[0]
      decryptedTags.push(tag)
      if (tag === 2) throw new Error('Decryption failed')
      return `plain-${tag}`
    }

    await expect(
      reencryptSplitSecrets(
        'old',
        'new',
        [row(10, 1, 2), row(20, 3, 4)],
        decrypt,
        async (password, plaintext) => {
          encryptedTags.push(`${password}:${plaintext}`)
          return blob(9)
        },
      ),
    ).rejects.toThrow(/Decryption failed/)
    expect(decryptedTags).toEqual([1, 2])
    expect(encryptedTags).toEqual([])
  })

  it('runs beforeEncrypt after every decrypt and before the first encrypt', async () => {
    const events: string[] = []
    const decrypt = async (_password: string, encrypted: EncryptedBlob) => {
      events.push(`decrypt-${encrypted.ciphertext[0]}`)
      return `plain-${encrypted.ciphertext[0]}`
    }

    await reencryptSplitSecrets(
      'old',
      'new',
      [row(10, 1, 2)],
      decrypt,
      async (_password, plaintext) => {
        events.push(`encrypt-${plaintext}`)
        return blob(9)
      },
      async () => {
        events.push('before-encrypt')
      },
    )

    expect(events).toEqual([
      'decrypt-1',
      'decrypt-2',
      'before-encrypt',
      'encrypt-plain-1',
      'encrypt-plain-2',
    ])
  })
})
