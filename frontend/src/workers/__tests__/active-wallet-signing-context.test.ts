import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AddressType } from '@/lib/wallet/wallet-domain-types'
import {
  WASM_CRYPTO_ERROR_CODE_NO_SIGNING_CONTEXT,
  wasmCryptoErrorCode,
} from '@/lib/shared/wasm-crypto-error'
import type { EncryptedBlobMessage } from '../secrets-channel-types'
import {
  NO_SIGNING_CONTEXT_MESSAGE,
  clearActiveWalletSigningContextForTests,
  replaceActiveWalletEncryptedMnemonic,
  setActiveWalletSigningContext,
  withDecryptedSigningMnemonic,
} from '../active-wallet-signing-context'

const encryptedMnemonic: EncryptedBlobMessage = {
  ciphertext: new Uint8Array([1, 2, 3]),
  iv: new Uint8Array(12),
  salt: new Uint8Array(16),
  kdfPhc: '$argon2id$v=19$m=8,t=1,p=1$c2FsdA$Y2lwaGVy',
}

const replacementMnemonic: EncryptedBlobMessage = {
  ...encryptedMnemonic,
  ciphertext: new Uint8Array([9, 9, 9]),
}

describe('active wallet signing context', () => {
  beforeEach(() => {
    clearActiveWalletSigningContextForTests()
  })

  it('fails clearly and does not decrypt when no signing context is set', async () => {
    const decryptMnemonic = vi.fn()
    await expect(
      withDecryptedSigningMnemonic(decryptMnemonic, async () => 'signed'),
    ).rejects.toThrow(NO_SIGNING_CONTEXT_MESSAGE)
    expect(decryptMnemonic).not.toHaveBeenCalled()
  })

  it('carries the no-signing-context code across the Comlink boundary', async () => {
    const signError = await withDecryptedSigningMnemonic(vi.fn(), async () => 'signed').catch(
      (error: unknown) => error,
    )
    expect(wasmCryptoErrorCode(signError)).toBe(WASM_CRYPTO_ERROR_CODE_NO_SIGNING_CONTEXT)
  })

  it('decrypts the cached mnemonic once per sign call', async () => {
    setActiveWalletSigningContext({
      encryptedMnemonic,
      addressType: AddressType.Taproot,
      accountId: 0,
    })
    const decryptMnemonic = vi.fn(async () => 'abandon abandon about')
    const seen: string[] = []

    await withDecryptedSigningMnemonic(decryptMnemonic, async (signingMaterial) => {
      seen.push(signingMaterial.mnemonic)
      expect(signingMaterial.addressType).toBe(AddressType.Taproot)
      expect(signingMaterial.accountId).toBe(0)
      return 'signed-once'
    })
    await withDecryptedSigningMnemonic(decryptMnemonic, async (signingMaterial) => {
      seen.push(signingMaterial.mnemonic)
      return 'signed-twice'
    })

    expect(decryptMnemonic).toHaveBeenCalledTimes(2)
    expect(decryptMnemonic).toHaveBeenNthCalledWith(1, encryptedMnemonic)
    expect(decryptMnemonic).toHaveBeenNthCalledWith(2, encryptedMnemonic)
    expect(seen).toEqual(['abandon abandon about', 'abandon abandon about'])
  })

  it('uses the replacement ciphertext after a password change', async () => {
    setActiveWalletSigningContext({
      encryptedMnemonic,
      addressType: AddressType.SegWit,
      accountId: 1,
    })
    replaceActiveWalletEncryptedMnemonic(replacementMnemonic)
    const decryptMnemonic = vi.fn(async () => 'seed words')

    await withDecryptedSigningMnemonic(decryptMnemonic, async () => 'signed')

    expect(decryptMnemonic).toHaveBeenCalledTimes(1)
    expect(decryptMnemonic).toHaveBeenCalledWith(replacementMnemonic)
  })

  it('replaces the whole context when another wallet is loaded', async () => {
    setActiveWalletSigningContext({
      encryptedMnemonic,
      addressType: AddressType.Taproot,
      accountId: 0,
    })
    setActiveWalletSigningContext({
      encryptedMnemonic: replacementMnemonic,
      addressType: AddressType.SegWit,
      accountId: 2,
    })
    const decryptMnemonic = vi.fn(async () => 'other seed')
    let seenAccountId = -1

    await withDecryptedSigningMnemonic(decryptMnemonic, async (signingMaterial) => {
      seenAccountId = signingMaterial.accountId
      expect(signingMaterial.addressType).toBe(AddressType.SegWit)
    })

    expect(decryptMnemonic).toHaveBeenCalledWith(replacementMnemonic)
    expect(seenAccountId).toBe(2)
  })
})
