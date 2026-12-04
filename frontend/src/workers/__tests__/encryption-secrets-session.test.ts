import { beforeEach, describe, expect, it } from 'vitest'
import {
  beginSecretsSession,
  endSecretsSession,
  isSecretsSessionActive,
  MSG_SECRETS_SESSION_ALREADY_ACTIVE,
  MSG_SECRETS_SESSION_IN_FLIGHT,
  MSG_SECRETS_SESSION_NOT_ACTIVE,
  withSessionPassword,
} from '@/workers/encryption-secrets-session'
import {
  createEncryptionServiceSessionApi,
  createSecretsSessionChannelApi,
} from '@/workers/encryption-secrets-session-api'
import type { EncryptedBlob } from '@/lib/shared/encrypted-blob-types'
import type { EncryptedMnemonicForWallet } from '@/workers/encryption-api'
import { STORED_MNEMONIC_IS_NOT_A_PHRASE } from '@/workers/revealable-mnemonic'
import {
  encodeNearZeroSessionSecret,
  NEAR_ZERO_SESSION_SECRET_IS_NOT_A_SECRET,
  NEAR_ZERO_WRAPPER_PASSWORD,
} from '@/workers/near-zero-session-secret'

const TWELVE_WORD_MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'

function encryptedMnemonic(walletId: number, tag: number): EncryptedMnemonicForWallet {
  return {
    walletId,
    mnemonic: {
      ciphertext: new Uint8Array([tag]),
      iv: new Uint8Array([2]),
      salt: new Uint8Array([3]),
      kdfPhc: 'phc',
    },
  }
}

describe('encryption-secrets-session', () => {
  beforeEach(() => {
    if (isSecretsSessionActive()) {
      endSecretsSession()
    }
  })

  it('beginSession enables decrypt and encrypt', async () => {
    const api = createSecretsSessionChannelApi(
      async (_password, _plaintext) => ({
        ciphertext: new Uint8Array([1]),
        iv: new Uint8Array([2]),
        salt: new Uint8Array([3]),
        kdfPhc: 'phc',
      }),
      async (password, encrypted) => `${password}:${encrypted.kdfPhc}`,
    )

    await api.beginSession('unlock-password')
    const decrypted = await api.decrypt({
      ciphertext: new Uint8Array([9]),
      iv: new Uint8Array([8]),
      salt: new Uint8Array([7]),
      kdfPhc: 'stored',
    })
    expect(decrypted).toBe('unlock-password:stored')

    const encrypted = await api.encrypt('payload-json')
    expect(encrypted.ciphertext).toEqual(new Uint8Array([1]))
  })

  it('decrypt without session throws stable error', async () => {
    const api = createSecretsSessionChannelApi(
      async () => ({
        ciphertext: new Uint8Array(),
        iv: new Uint8Array(),
        salt: new Uint8Array(),
        kdfPhc: 'phc',
      }),
      async () => 'ok',
    )

    await expect(
      api.decrypt({
        ciphertext: new Uint8Array([1]),
        iv: new Uint8Array([2]),
        salt: new Uint8Array([3]),
        kdfPhc: 'phc',
      }),
    ).rejects.toThrow(MSG_SECRETS_SESSION_NOT_ACTIVE)
  })

  it('endSession clears session', async () => {
    beginSecretsSession('pw')
    endSecretsSession()
    expect(isSecretsSessionActive()).toBe(false)
    await expect(withSessionPassword(async () => 'x')).rejects.toThrow(
      MSG_SECRETS_SESSION_NOT_ACTIVE,
    )
  })

  it('beginSession rejects when already active', () => {
    beginSecretsSession('pw')
    expect(() => beginSecretsSession('other')).toThrow(MSG_SECRETS_SESSION_ALREADY_ACTIVE)
    endSecretsSession()
  })

  it('endSession rejects while in-flight', async () => {
    beginSecretsSession('pw')
    let releaseInFlight: (() => void) | undefined
    const inFlight = new Promise<void>((resolve) => {
      releaseInFlight = resolve
    })

    const pending = withSessionPassword(async () => {
      await inFlight
      return 'done'
    })

    await expect(async () => endSecretsSession()).rejects.toThrow(MSG_SECRETS_SESSION_IN_FLIGHT)
    releaseInFlight!()
    await pending
    endSecretsSession()
  })

  it('lock can end the session during the duplicate mnemonic check, which then aborts', async () => {
    const decryptedTags: number[] = []
    const api = createEncryptionServiceSessionApi(
      async () => {
        throw new Error('encrypt is not used by the duplicate check')
      },
      async (_password, encrypted) => {
        const tag = encrypted.ciphertext[0]
        decryptedTags.push(tag)
        if (tag === 1) {
          endSecretsSession()
        }
        return 'different phrase'
      },
    )

    await api.beginSecretsSession('pw')

    await expect(
      api.findFirstWalletIdWithSameMnemonic('candidate phrase', [
        encryptedMnemonic(10, 1),
        encryptedMnemonic(20, 2),
      ]),
    ).rejects.toThrow(MSG_SECRETS_SESSION_NOT_ACTIVE)
    expect(decryptedTags).toEqual([1])
    expect(isSecretsSessionActive()).toBe(false)
  })

  it('reports a stored mnemonic that fails to decrypt as undecryptable', async () => {
    const api = createEncryptionServiceSessionApi(
      async () => {
        throw new Error('encrypt is not used by the duplicate check')
      },
      async (_password, encrypted) => {
        if (encrypted.ciphertext[0] === 2) {
          throw new Error('Decryption failed: incorrect password or corrupted data')
        }
        return 'different phrase'
      },
    )

    await api.beginSecretsSession('pw')

    await expect(
      api.findFirstWalletIdWithSameMnemonic('candidate phrase', [
        encryptedMnemonic(10, 1),
        encryptedMnemonic(20, 2),
      ]),
    ).resolves.toEqual({ outcome: 'undecryptable', walletId: 20 })
  })

  it('revealStoredMnemonic decrypts only the mnemonic blob with the session', async () => {
    const mnemonicBlob: EncryptedBlob = {
      ciphertext: new Uint8Array([4]),
      iv: new Uint8Array([5]),
      salt: new Uint8Array([6]),
      kdfPhc: 'mnemonic-phc',
    }
    const decryptedBlobs: EncryptedBlob[] = []
    const api = createEncryptionServiceSessionApi(
      async () => {
        throw new Error('encrypt is not used by mnemonic reveal')
      },
      async (_password, encrypted) => {
        decryptedBlobs.push(encrypted)
        return TWELVE_WORD_MNEMONIC
      },
    )

    await api.beginSecretsSession('session-password')
    await expect(api.revealStoredMnemonic({ encryptedMnemonic: mnemonicBlob })).resolves.toBe(
      TWELVE_WORD_MNEMONIC,
    )
    expect(decryptedBlobs).toEqual([mnemonicBlob])
  })

  it('revealStoredMnemonic decrypts only the mnemonic blob with a one-shot password', async () => {
    const mnemonicBlob: EncryptedBlob = {
      ciphertext: new Uint8Array([7]),
      iv: new Uint8Array([8]),
      salt: new Uint8Array([9]),
      kdfPhc: 'mnemonic-phc',
    }
    const decryptedBlobs: Array<{ password: string; encrypted: EncryptedBlob }> = []
    const api = createEncryptionServiceSessionApi(
      async () => {
        throw new Error('encrypt is not used by mnemonic reveal')
      },
      async (password, encrypted) => {
        decryptedBlobs.push({ password, encrypted })
        return `  ${TWELVE_WORD_MNEMONIC}  `
      },
    )

    await expect(
      api.revealStoredMnemonic({
        encryptedMnemonic: mnemonicBlob,
        password: 'typed-password',
      }),
    ).resolves.toBe(TWELVE_WORD_MNEMONIC)
    expect(decryptedBlobs).toEqual([{ password: 'typed-password', encrypted: mnemonicBlob }])
    expect(isSecretsSessionActive()).toBe(false)
  })

  it('revealStoredMnemonic without a session or password throws', async () => {
    const api = createEncryptionServiceSessionApi(
      async () => {
        throw new Error('encrypt is not used by mnemonic reveal')
      },
      async () => 'phrase',
    )

    await expect(
      api.revealStoredMnemonic({
        encryptedMnemonic: {
          ciphertext: new Uint8Array([1]),
          iv: new Uint8Array([2]),
          salt: new Uint8Array([3]),
          kdfPhc: 'phc',
        },
      }),
    ).rejects.toThrow(MSG_SECRETS_SESSION_NOT_ACTIVE)
  })

  it('revealStoredMnemonic refuses payload JSON', async () => {
    const payloadJson =
      '{"lightningNwcConnections":[{"connectionString":"nostr+walletconnect://secret"}]}'
    const api = createEncryptionServiceSessionApi(
      async () => {
        throw new Error('encrypt is not used by mnemonic reveal')
      },
      async () => payloadJson,
    )

    await expect(
      api.revealStoredMnemonic({
        encryptedMnemonic: {
          ciphertext: new Uint8Array([1]),
          iv: new Uint8Array([2]),
          salt: new Uint8Array([3]),
          kdfPhc: 'phc',
        },
        password: 'typed-password',
      }),
    ).rejects.toThrow(STORED_MNEMONIC_IS_NOT_A_PHRASE)
  })

  it('sessionOpensCiphertext returns a boolean and discards the plaintext', async () => {
    const api = createEncryptionServiceSessionApi(
      async () => {
        throw new Error('encrypt is not used by the open check')
      },
      async (_password, encrypted) => {
        if (encrypted.ciphertext[0] === 2) {
          throw new Error('Decryption failed: incorrect password or corrupted data')
        }
        return '{"lightningNwcConnections":[{"connectionString":"nostr+walletconnect://secret"}]}'
      },
    )
    const blob = (tag: number): EncryptedBlob => ({
      ciphertext: new Uint8Array([tag]),
      iv: new Uint8Array([2]),
      salt: new Uint8Array([3]),
      kdfPhc: 'phc',
    })

    await api.beginSecretsSession('pw')
    await expect(api.sessionOpensCiphertext(blob(1))).resolves.toBe(true)
    await expect(api.sessionOpensCiphertext(blob(2))).resolves.toBe(false)
  })

  it('unwrapNearZeroSessionSecret uses the wrapper password and refuses payload JSON', async () => {
    const seenPasswords: string[] = []
    const api = createEncryptionServiceSessionApi(
      async () => {
        throw new Error('encrypt is not used by near-zero unwrap')
      },
      async (password) => {
        seenPasswords.push(password)
        return '{"descriptorWallets":[]}'
      },
    )

    await expect(
      api.unwrapNearZeroSessionSecret({
        ciphertext: new Uint8Array([1]),
        iv: new Uint8Array([2]),
        salt: new Uint8Array([3]),
        kdfPhc: 'phc',
      }),
    ).rejects.toThrow(NEAR_ZERO_SESSION_SECRET_IS_NOT_A_SECRET)
    expect(seenPasswords).toEqual([NEAR_ZERO_WRAPPER_PASSWORD])
  })

  it('unwrapNearZeroSessionSecret returns a canonical session secret', async () => {
    const secret = encodeNearZeroSessionSecret(new Uint8Array(32).fill(7))
    const api = createEncryptionServiceSessionApi(
      async () => {
        throw new Error('encrypt is not used by near-zero unwrap')
      },
      async (password) => {
        if (password !== NEAR_ZERO_WRAPPER_PASSWORD) {
          throw new Error('wrong password')
        }
        return secret
      },
    )

    await expect(
      api.unwrapNearZeroSessionSecret({
        ciphertext: new Uint8Array([1]),
        iv: new Uint8Array([2]),
        salt: new Uint8Array([3]),
        kdfPhc: 'phc',
      }),
    ).resolves.toBe(secret)
  })
})
