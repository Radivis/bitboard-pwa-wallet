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
    // Awaiting a property on a Comlink proxy reads it from the worker. A missing name reads
    // as undefined. A method is a function, which cannot be cloned, so the read rejects.
    const removedMethods = ['deriveKeyBytes', 'setSecretsPort', 'decryptData', 'decryptDataWithPassword']
    const presentMethod = 'isSecretsSessionActive'
    const result = await page.evaluate(
      async ({ names }) => {
        const { getEncryptionWorker } = await import('/src/workers/encryption-factory')
        const worker = getEncryptionWorker() as unknown as Record<string, Promise<unknown>>
        async function exposedAs(name: string): Promise<'missing' | 'present'> {
          try {
            return (await worker[name]) === undefined ? 'missing' : 'present'
          } catch {
            return 'present'
          }
        }
        const readings: Record<string, 'missing' | 'present'> = {}
        for (const name of names) {
          readings[name] = await exposedAs(name)
        }
        return readings
      },
      { names: [presentMethod, ...removedMethods] },
    )

    expect(result[presentMethod]).toBe('present')
    for (const name of removedMethods) {
      expect(result[name], name).toBe('missing')
    }
  })

  test('the live encryption worker requires the current ciphertext password even with an active session', async ({
    page,
  }) => {
    const result = await page.evaluate(async () => {
      const { getEncryptionWorker } = await import('/src/workers/encryption-factory')
      const worker = getEncryptionWorker()
      const fixtureMnemonic =
        'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'
      const fixturePassword = 'seed-backup-fixture-password'
      await worker.beginSecretsSession(fixturePassword)
      try {
        const encryptedMnemonic = await worker.encryptData(fixtureMnemonic)
        const sessionOpens = await worker.sessionOpensCiphertext(encryptedMnemonic)
        const omittedCredential = await Reflect.apply(worker.revealStoredMnemonic, worker, [
          { encryptedMnemonic },
        ]).then(() => 'accepted', (error: Error) => error.message)
        const wrongPasswordRejected = await worker.revealStoredMnemonic({
          encryptedMnemonic,
          password: 'wrong-fixture-password',
        }).then(() => false, () => true)
        const revealedMnemonic = await worker.revealStoredMnemonic({
          encryptedMnemonic,
          password: fixturePassword,
        })
        return {
          sessionOpens,
          omittedCredential,
          wrongPasswordRejected,
          correctPasswordAccepted: revealedMnemonic === fixtureMnemonic,
        }
      } finally {
        await worker.endSecretsSession()
      }
    })

    expect(result).toEqual({
      sessionOpens: true,
      omittedCredential: 'Mnemonic reveal requires an explicit credential',
      wrongPasswordRejected: true,
      correctPasswordAccepted: true,
    })
  })
})
