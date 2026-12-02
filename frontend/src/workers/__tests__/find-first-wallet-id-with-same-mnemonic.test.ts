import { describe, expect, it } from 'vitest'
import type { EncryptedBlob } from '@/lib/shared/encrypted-blob-types'
import type { EncryptedMnemonicForWallet } from '@/workers/encryption-api'
import { findFirstWalletIdWithSameMnemonic } from '@/workers/find-first-wallet-id-with-same-mnemonic'

function mnemonicBlob(tag: number): EncryptedBlob {
  return {
    ciphertext: new Uint8Array([tag]),
    iv: new Uint8Array([1]),
    salt: new Uint8Array([2]),
    kdfPhc: 'phc',
  }
}

function encryptedMnemonic(walletId: number, tag: number): EncryptedMnemonicForWallet {
  return { walletId, mnemonic: mnemonicBlob(tag) }
}

describe('findFirstWalletIdWithSameMnemonic', () => {
  it('returns the first matching wallet id and does not decrypt later rows', async () => {
    const decryptedTags: number[] = []
    const decryptMnemonic = async (encrypted: EncryptedBlob) => {
      const tag = encrypted.ciphertext[0]
      decryptedTags.push(tag)
      if (tag === 1) return 'other phrase'
      if (tag === 2) return 'Alpha Beta'
      return 'later phrase'
    }

    const walletId = await findFirstWalletIdWithSameMnemonic(
      '  alpha   beta ',
      [encryptedMnemonic(10, 1), encryptedMnemonic(20, 2), encryptedMnemonic(30, 3)],
      decryptMnemonic,
    )

    expect(walletId).toBe(20)
    expect(decryptedTags).toEqual([1, 2])
  })

  it('rejects when a decrypt throws', async () => {
    const decryptMnemonic = async (encrypted: EncryptedBlob) => {
      if (encrypted.ciphertext[0] === 2) {
        throw new Error('Decryption failed: incorrect password or corrupted data')
      }
      return 'different phrase'
    }

    await expect(
      findFirstWalletIdWithSameMnemonic(
        'candidate phrase',
        [encryptedMnemonic(10, 1), encryptedMnemonic(20, 2)],
        decryptMnemonic,
      ),
    ).rejects.toThrow(/Decryption failed/)
  })
})