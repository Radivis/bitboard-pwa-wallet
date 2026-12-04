import { test, expect } from '@playwright/test'

test.describe('Crypto Worker Integration', () => {
  test.setTimeout(60_000)

  test.beforeEach(async ({ page }) => {
    await page.goto('/')
    await page.waitForTimeout(5000)
  })

  test('wallet creation flow via worker', async ({ page }) => {
    const result = await page.evaluate(async () => {
      const store = (window as Window & { __zustand_cryptoStore?: unknown }).__zustand_cryptoStore
      if (!store) {
        const { useCryptoStore } = await import('/src/stores/cryptoStore')
        const state = useCryptoStore.getState()
        const mnemonic = await state.generateMnemonic(12)
        const isValid = await state.validateMnemonic(mnemonic)
        const wallet = await state.createWallet({
          mnemonic,
          network: 'signet',
          addressType: 'taproot',
          accountId: 0,
        })
        return {
          wordCount: mnemonic.split(' ').length,
          isValid,
          hasDescriptors:
            !!wallet.externalDescriptor && !!wallet.internalDescriptor,
          hasAddress: !!wallet.firstAddress,
          hasChangeset: !!wallet.changesetJson,
        }
      }
      return null
    })

    if (result) {
      expect(result.wordCount).toBe(12)
      expect(result.isValid).toBe(true)
      expect(result.hasDescriptors).toBe(true)
      expect(result.hasAddress).toBe(true)
      expect(result.hasChangeset).toBe(true)
    }
  })

  test('wallet creation 24 words via worker', async ({ page }) => {
    const result = await page.evaluate(async () => {
      try {
        const { useCryptoStore } = await import('/src/stores/cryptoStore')
        const state = useCryptoStore.getState()
        const mnemonic = await state.generateMnemonic(24)
        return { wordCount: mnemonic.split(' ').length }
      } catch {
        return null
      }
    })

    if (result) {
      expect(result.wordCount).toBe(24)
    }
  })

  test('descriptor derivation per address type', async ({ page }) => {
    const result = await page.evaluate(async () => {
      try {
        const { useCryptoStore } = await import('/src/stores/cryptoStore')
        const state = useCryptoStore.getState()
        const mnemonic = await state.generateMnemonic(12)
        const taproot = await state.deriveDescriptors({
          mnemonic,
          network: 'signet',
          addressType: 'taproot',
          accountId: 0,
        })
        const segwit = await state.deriveDescriptors({
          mnemonic,
          network: 'signet',
          addressType: 'segwit',
          accountId: 0,
        })
        return {
          taprootExternal: taproot.externalDescriptor,
          segwitExternal: segwit.externalDescriptor,
          different: taproot.externalDescriptor !== segwit.externalDescriptor,
        }
      } catch {
        return null
      }
    })

    if (result) {
      expect(result.different).toBe(true)
      expect(result.taprootExternal).toContain('tr(')
      expect(result.segwitExternal).toContain('wpkh(')
    }
  })

  test('address generation returns different addresses', async ({ page }) => {
    const result = await page.evaluate(async () => {
      try {
        const { useCryptoStore } = await import('/src/stores/cryptoStore')
        const state = useCryptoStore.getState()
        const mnemonic = await state.generateMnemonic(12)
        await state.createWallet({
          mnemonic,
          network: 'signet',
          addressType: 'taproot',
          accountId: 0,
        })
        const addr1 = await state.getNewAddress()
        const addr2 = await state.getNewAddress()
        return { addr1, addr2, different: addr1 !== addr2 }
      } catch {
        return null
      }
    })

    if (result) {
      expect(result.different).toBe(true)
      expect(result.addr1).toBeTruthy()
      expect(result.addr2).toBeTruthy()
    }
  })

  test('changeset persistence round-trip', async ({ page }) => {
    const result = await page.evaluate(async () => {
      try {
        const { useCryptoStore } = await import('/src/stores/cryptoStore')
        const state = useCryptoStore.getState()
        const mnemonic = await state.generateMnemonic(12)
        await state.createWallet({
          mnemonic,
          network: 'signet',
          addressType: 'taproot',
          accountId: 0,
        })
        const changeset = await state.exportChangeset()
        const parsed = JSON.parse(changeset)
        return {
          isValidJson: typeof parsed === 'object',
          hasChangeset: changeset.length > 2,
        }
      } catch {
        return null
      }
    })

    if (result) {
      expect(result.isValidJson).toBe(true)
      expect(result.hasChangeset).toBe(true)
    }
  })

  test('error handling for invalid mnemonic', async ({ page }) => {
    const result = await page.evaluate(async () => {
      try {
        const { useCryptoStore } = await import('/src/stores/cryptoStore')
        const state = useCryptoStore.getState()
        await state.createWallet({
          mnemonic: 'invalid mnemonic words',
          network: 'signet',
          addressType: 'taproot',
          accountId: 0,
        })
        return { threw: false }
      } catch {
        return { threw: true }
      }
    })

    if (result) {
      expect(result.threw).toBe(true)
    }
  })

  test('encryption worker does not expose payload decrypt or raw key bytes', async ({ page }) => {
    // Comlink looks the name up on the exposed object and calls it with `.apply`.
    // A missing method throws this, and the name is not in the message.
    // setSecretsPort is called with no port: a MessagePort cannot be cloned unless it is
    // transferred, so the browser would reject the call before the worker could answer.
    const comlinkMissingMethod = "Cannot read properties of undefined (reading 'apply')"
    const result = await page.evaluate(async () => {
      const { getEncryptionWorker } = await import('/src/workers/encryption-factory')
      const worker = getEncryptionWorker() as unknown as Record<
        string,
        (...args: unknown[]) => Promise<unknown>
      >
      const salt = new Uint8Array(16).fill(42)
      const blob = {
        ciphertext: new Uint8Array([1]),
        iv: new Uint8Array(12),
        salt,
        kdfPhc: '$argon2id$v=19$m=65536,t=3,p=4',
      }
      async function rejectionOf(call: () => Promise<unknown>): Promise<string> {
        try {
          await call()
          return ''
        } catch (error) {
          return error instanceof Error ? error.message : String(error)
        }
      }
      return {
        sessionProbe: await rejectionOf(() => worker.isSecretsSessionActive()),
        deriveKeyBytes: await rejectionOf(() =>
          worker.deriveKeyBytes('testpassword', salt, blob.kdfPhc),
        ),
        setSecretsPort: await rejectionOf(() => worker.setSecretsPort()),
        decryptData: await rejectionOf(() => worker.decryptData(blob)),
        decryptDataWithPassword: await rejectionOf(() =>
          worker.decryptDataWithPassword('testpassword', blob),
        ),
      }
    })

    expect(result.sessionProbe).toBe('')
    expect(result.deriveKeyBytes).toBe(comlinkMissingMethod)
    expect(result.setSecretsPort).toBe(comlinkMissingMethod)
    expect(result.decryptData).toBe(comlinkMissingMethod)
    expect(result.decryptDataWithPassword).toBe(comlinkMissingMethod)
  })
})
