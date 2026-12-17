import { test, expect } from '@playwright/test'
import {
  TEST_PASSWORD,
  dismissSetAppPasswordModalIfPresent,
  expectNoInitialWalletSyncErrorToast,
  readCreateWalletBackupWords,
} from './helpers/wallet-setup'

test.describe('Wallet Creation Flow', () => {
  test('wallet creation full flow', async ({ page }) => {
    await page.goto('/wallet/setup')

    await expect(page.getByRole('button', { name: 'Create New Wallet' })).toBeVisible({
      timeout: 30_000,
    })
    await expect(page.getByRole('button', { name: 'Import Wallet' })).toBeVisible()

    await page.getByRole('button', { name: 'Create New Wallet' }).click()

    await dismissSetAppPasswordModalIfPresent(page, TEST_PASSWORD)

    await expect(page.getByText('Step 1/3')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Create Wallet' })).toBeVisible()
    await expect(page.getByRole('button', { name: '12 Words' })).toBeVisible()
    await expect(page.getByRole('button', { name: '24 Words' })).toBeVisible()

    await page.getByRole('button', { name: 'Generate and show words' }).click()

    await expect(page.getByText('Step 2/3')).toBeVisible({ timeout: 15000 })
    await expect(page.getByText('Backup Seed Phrase')).toBeVisible()

    const words = await readCreateWalletBackupWords(page)
    expect(words.length).toBeGreaterThanOrEqual(12)

    await page.getByRole('button', { name: "I've Written It Down" }).click()

    await expect(page.getByText('Step 3/3')).toBeVisible()
    await expect(page.getByText('Verify Seed Phrase')).toBeVisible()

    const inputs = page.getByPlaceholder(/Enter word #/)
    const inputCount = await inputs.count()
    expect(inputCount).toBe(3)

    for (let i = 0; i < inputCount; i++) {
      const placeholder = await inputs.nth(i).getAttribute('placeholder')
      const wordNum = parseInt(placeholder!.replace('Enter word #', ''))
      await inputs.nth(i).fill(words[wordNum - 1])
    }

    await page.getByRole('button', { name: 'Confirm & Finish' }).click()

    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible({ timeout: 30000 })
    await expect(page.getByText('Balance')).toBeVisible()
    await expectNoInitialWalletSyncErrorToast(page)
  })
})
