import { test, expect, type Page } from '@playwright/test'
import {
  TEST_PASSWORD,
  createWalletViaUI,
  dismissSetAppPasswordModalIfPresent,
} from './helpers/wallet-setup'
import { clickDrawerNavLink } from './helpers/drawer-nav'
import {
  clickSettingsNetworkButton,
  waitForSettingsNetworkSwitchComplete,
} from './helpers/settings-waits'

async function getDocumentNetwork(page: Page): Promise<string | undefined> {
  return page.evaluate(() => document.documentElement.dataset.network)
}

test.describe('Infomode on Settings', () => {
  test('toggle infomode, then switch to Labnet from the network drawer', async ({ page }) => {
    test.setTimeout(120_000)
    await createWalletViaUI(page)

    await clickDrawerNavLink(page, 'Settings')
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
    await expect(page.getByText('Currency / unit defaults')).toBeVisible()
    await expect(page.locator('[data-infomode-id="settings-network-card"]')).toHaveCount(0)

    await page.getByRole('button', { name: 'Turn on infomode' }).click()
    await expect(page.getByText('Infomode on')).toBeVisible()
    await page.getByRole('button', { name: 'Turn off infomode' }).click()
    await expect(page.getByText('Infomode off')).toBeVisible()

    const networkBefore = await getDocumentNetwork(page)
    expect(networkBefore).toBeDefined()
    expect(networkBefore).not.toBe('lab')

    await clickSettingsNetworkButton(page, 'Labnet')
    await waitForSettingsNetworkSwitchComplete(page)
    await expect
      .poll(async () => getDocumentNetwork(page), { timeout: 60_000 })
      .toBe('lab')
  })
})

test.describe('Infomode on Create Wallet', () => {
  test('explains the word count without a toast, and suppresses choosing 24 words', async ({
    page,
  }) => {
    const suppressionMessage = /Action has been suppressed due to active infomode/
    const infomodeDialog = page.getByRole('dialog', { name: 'Infomode explanation' })

    await page.goto('/wallet/setup')
    await page.getByRole('button', { name: 'Create New Wallet' }).click()
    await dismissSetAppPasswordModalIfPresent(page, TEST_PASSWORD)
    await expect(page.getByText('Step 1/3')).toBeVisible()

    await page.getByRole('button', { name: 'Turn on infomode' }).click()
    await expect(page.getByText('Infomode on')).toBeVisible()

    await page.getByText('Word Count', { exact: true }).click()
    await expect(page.getByText(suppressionMessage)).toHaveCount(0)
    await expect(infomodeDialog).toBeVisible()
    await expect(infomodeDialog.getByRole('heading', { name: 'Word Count' })).toBeVisible()

    await page.getByRole('button', { name: 'Close explanation' }).click()
    await expect(page.locator('[data-infomode-popup]')).toHaveCount(0)

    await page.getByRole('button', { name: '24 Words' }).click()
    await expect(page.getByText(suppressionMessage)).toBeVisible()
    await expect(infomodeDialog).toBeVisible()
    await expect(infomodeDialog.getByRole('heading', { name: '24-word backup' })).toBeVisible()
    await expect(page.getByRole('button', { name: '12 Words' })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('button', { name: '24 Words' })).toHaveAttribute('aria-pressed', 'false')
  })
})
