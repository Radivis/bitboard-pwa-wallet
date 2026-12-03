import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { EncryptedBlob } from '@/lib/shared/encrypted-blob-types'

const activeWalletId = vi.hoisted(() => ({ value: null as number | null }))
const replaceWalletSecretsSession = vi.hoisted(() => vi.fn(async () => undefined))
const setActiveWalletEncryptedMnemonic = vi.hoisted(() => vi.fn(async () => undefined))
const encryptedMnemonic: EncryptedBlob = {
  ciphertext: new Uint8Array([7, 7]),
  iv: new Uint8Array(12),
  salt: new Uint8Array(16),
  kdfPhc: 'kdf',
}

vi.mock('@/db/database', () => ({
  getDatabase: () => ({ name: 'test-db' }),
}))

vi.mock('@/db/wallet-persistence', () => ({
  getWalletSecretsEncrypted: vi.fn(async () => ({
    mnemonic: encryptedMnemonic,
    payload: encryptedMnemonic,
  })),
}))

vi.mock('@/lib/wallet/wallet-secrets-session', () => ({
  replaceWalletSecretsSession,
}))

vi.mock('@/stores/walletStore', () => ({
  useWalletStore: {
    getState: () => ({ activeWalletId: activeWalletId.value }),
  },
}))

vi.mock('@/stores/cryptoStore', () => ({
  useCryptoStore: {
    getState: () => ({ setActiveWalletEncryptedMnemonic }),
  },
}))

import { getWalletSecretsEncrypted } from '@/db/wallet-persistence'
import { refreshActiveWalletSigningContextAfterPasswordChange } from '@/lib/wallet/refresh-active-wallet-signing-context'

describe('refreshActiveWalletSigningContextAfterPasswordChange', () => {
  beforeEach(() => {
    activeWalletId.value = null
    vi.clearAllMocks()
  })

  it('gives the worker the active wallet mnemonic ciphertext after the session swap', async () => {
    activeWalletId.value = 4

    await refreshActiveWalletSigningContextAfterPasswordChange('new-password')

    expect(replaceWalletSecretsSession).toHaveBeenCalledWith('new-password')
    expect(getWalletSecretsEncrypted).toHaveBeenCalledWith({ name: 'test-db' }, 4)
    expect(setActiveWalletEncryptedMnemonic).toHaveBeenCalledWith(encryptedMnemonic)
  })

  it('does not touch the worker when no wallet is loaded', async () => {
    await refreshActiveWalletSigningContextAfterPasswordChange('new-password')

    expect(replaceWalletSecretsSession).toHaveBeenCalledWith('new-password')
    expect(setActiveWalletEncryptedMnemonic).not.toHaveBeenCalled()
  })
})
