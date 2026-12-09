import { type Page, expect } from '@playwright/test'
import { TEST_MNEMONIC_12 } from '@/test-utils/test-providers'
import { goToWalletTab } from './wallet-nav'

export const TEST_MNEMONIC = TEST_MNEMONIC_12

export const TEST_PASSWORD = 'TestP@ssword123'

/**
 * Esplora initial sync can finish after navigation; failure surfaces as a Sonner error toast
 * (see `reportWalletSyncError` in wallet-sync-error-toast). Call after the dashboard is visible.
 * Uses a modest window so a late toast fails the test without dragging every passing run.
 */
export async function expectNoInitialWalletSyncErrorToast(page: Page) {
  // Use .first() because Sonner toasts have separate title/description divs that
  // might both match the pattern, causing strict mode violations.
  const syncErrorToast = page
    .getByText(
      /Initial sync failed|chain data may be stale|wallet unlocked but data may be stale/,
    )
    .first()
  await expect(syncErrorToast).not.toBeVisible({ timeout: 12_000 })
}

/** First-run blocking dialog on /wallet/setup/create and /wallet/setup/import when no wallets exist yet. */
export async function dismissSetAppPasswordModalIfPresent(page: Page, password: string) {
  const heading = page.getByRole('heading', { name: 'Set Bitcoin Codex app password' })
  try {
    await heading.waitFor({ state: 'visible', timeout: 8000 })
  } catch {
    return
  }
  await page.locator('#app-password').fill(password)
  await page.locator('#app-confirm-password').fill(password)
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(heading).not.toBeVisible({ timeout: 15_000 })
}

/** Shown when restoring/importing without an active encryption-worker secrets session. */
export async function confirmConfirmAppPasswordModalIfPresent(page: Page, password: string) {
  const heading = page.getByRole('heading', { name: 'Confirm app password' })
  try {
    await heading.waitFor({ state: 'visible', timeout: 3000 })
  } catch {
    return
  }
  await page.getByLabel('Bitcoin Codex app password').fill(password)
  await page.getByRole('button', { name: 'Restore wallet' }).click()
  await expect(heading).not.toBeVisible({ timeout: 15_000 })
}

/**
 * After a full navigation (e.g. `page.goto`), session memory is cleared but wallets remain in IndexedDB.
 * Setup create/import routes then show "Unlock to continue" instead of the form.
 */
export async function dismissSetupUnlockIfPresent(page: Page, password: string) {
  const heading = page.getByRole('heading', { name: 'Unlock to continue' })
  try {
    await heading.waitFor({ state: 'visible', timeout: 8000 })
  } catch {
    return
  }
  await page.getByLabel('Bitcoin Codex app password').fill(password)
  await page.getByRole('button', { name: 'Unlock' }).click()
  await expect(heading).not.toBeVisible({ timeout: 60_000 })
}

export async function readCreateWalletBackupWords(page: Page): Promise<string[]> {
  const badges = page.locator('[data-slot="design-badge"]')
  await expect(badges.first()).toBeVisible()
  const count = await badges.count()
  const words: string[] = []
  for (let index = 0; index < count; index++) {
    const text = (await badges.nth(index).textContent())?.trim() ?? ''
    const separatorIndex = text.indexOf(' ')
    const word = separatorIndex === -1 ? text : text.slice(separatorIndex + 1)
    if (word) words.push(word)
  }
  return words
}

export async function finishCreateWalletFromGenerateStep(page: Page): Promise<void> {
  await expect(page.getByText('Step 1/3')).toBeVisible()
  const generateButton = page.getByRole('button', { name: 'Generate and show words' })
  await expect(generateButton).toBeEnabled()
  await generateButton.click()

  await expect(page.getByText('Step 2/3')).toBeVisible({ timeout: 30000 })

  const words = await readCreateWalletBackupWords(page)

  await page.getByRole('button', { name: "I've Written It Down" }).click()
  await expect(page.getByText('Step 3/3')).toBeVisible()

  const inputs = page.getByPlaceholder(/Enter word #/)
  const inputCount = await inputs.count()
  for (let i = 0; i < inputCount; i++) {
    const placeholder = await inputs.nth(i).getAttribute('placeholder')
    const wordNum = parseInt(placeholder!.replace('Enter word #', ''))
    await inputs.nth(i).fill(words[wordNum - 1])
  }

  await page.getByRole('button', { name: 'Confirm & Finish' }).click()

  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible({
    timeout: 60_000,
  })
  await expectNoInitialWalletSyncErrorToast(page)
}

export async function createWalletViaUI(page: Page) {
  await page.goto('/wallet/setup')
  await page.getByRole('button', { name: 'Create New Wallet' }).click()

  await dismissSetAppPasswordModalIfPresent(page, TEST_PASSWORD)
  await finishCreateWalletFromGenerateStep(page)
}

/** Adds a wallet while the app password session is already unlocked. */
export async function createAdditionalWalletViaUI(page: Page): Promise<void> {
  await goToWalletTab(page, 'Management')
  await page.getByRole('button', { name: 'Add Wallet' }).click()
  await page.getByRole('button', { name: 'Create New Wallet' }).click()
  await dismissSetupUnlockIfPresent(page, TEST_PASSWORD)
  await dismissSetAppPasswordModalIfPresent(page, TEST_PASSWORD)
  await finishCreateWalletFromGenerateStep(page)
}

export async function renameActiveWallet(page: Page, walletName: string): Promise<void> {
  await goToWalletTab(page, 'Management')
  const nameInput = page.getByLabel('Wallet name')
  await expect(nameInput).toBeVisible()
  await nameInput.fill(walletName)
  await page.getByRole('button', { name: 'Save name' }).click()
  await expect(page.getByText('Wallet name updated')).toBeVisible()
}

export async function importWalletViaUI(
  page: Page,
  mnemonic: string = TEST_MNEMONIC,
  password: string = TEST_PASSWORD,
) {
  await page.goto('/wallet/setup')
  await page.getByRole('button', { name: 'Import Wallet' }).click()
  await page.waitForURL(/\/wallet\/setup\/import(?:\/|\?|$)/)

  await dismissSetAppPasswordModalIfPresent(page, password)
  await dismissSetupUnlockIfPresent(page, password)

  await page.getByLabel('Seed Phrase').fill(mnemonic)
  await expect(page.getByText('Valid mnemonic')).toBeVisible({ timeout: 10000 })

  await page.getByRole('button', { name: 'Restore Wallet' }).click()
  await confirmConfirmAppPasswordModalIfPresent(page, password)

  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible({
    timeout: 60000,
  })
  await expectNoInitialWalletSyncErrorToast(page)
}

/**
 * Lock replaces the wallet page, then leaves wallet routes. The privacy notice
 * is that signal. A wallet that has not finished the introduction is then sent
 * from Start to `/guides/introduction`, with the notice still visible.
 */
export async function waitForWalletLockRedirectToStart(page: Page): Promise<void> {
  await expect(
    page.getByRole('region', { name: 'Wallet lock privacy notice' }),
  ).toBeVisible({ timeout: 15_000 })
  await expect
    .poll(() => !new URL(page.url()).pathname.startsWith('/wallet'), { timeout: 15_000 })
    .toBe(true)
}

export async function expectWalletUnlockDialog(page: Page): Promise<void> {
  await expect(page.getByRole('dialog', { name: 'Unlock Wallet' })).toBeVisible({
    timeout: 15_000,
  })
}

export async function fillWalletUnlockDialog(
  page: Page,
  password: string,
): Promise<void> {
  const unlockDialog = page.getByRole('dialog', { name: 'Unlock Wallet' })
  await unlockDialog.locator('#unlock-password').fill(password)
  const unlockButton = unlockDialog.getByRole('button', { name: 'Unlock' })
  await expect(unlockButton).toBeEnabled({ timeout: 10_000 })
  await unlockButton.click()
}

export async function dismissWalletUnlockDialog(page: Page): Promise<void> {
  const unlockDialog = page.getByRole('dialog', { name: 'Unlock Wallet' })
  await unlockDialog.getByRole('button', { name: 'Close', exact: true }).click()
}

export async function unlockWalletViaUI(
  page: Page,
  password: string = TEST_PASSWORD,
) {
  await expectWalletUnlockDialog(page)
  await fillWalletUnlockDialog(page, password)
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible({
    timeout: 60_000,
  })
}
