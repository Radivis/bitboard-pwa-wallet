import { expect, test, type Page } from '@playwright/test'
import type { E2eDescriptorBalanceSeed } from '@/lib/wallet/e2e/e2e-descriptor-balance-seed'
import { AddressType } from '@/lib/wallet/wallet-domain-types'
import { clickDrawerNavLink } from './helpers/drawer-nav'
import {
  createAdditionalWalletViaUI,
  createWalletViaUI,
  renameActiveWallet,
} from './helpers/wallet-setup'

const ALPHA_WALLET_NAME = 'Alpha Wallet'
const BETA_WALLET_NAME = 'Beta Wallet'
const GAMMA_WALLET_NAME = 'Gamma Wallet'

async function seedDescriptorBalance(page: Page, seed: E2eDescriptorBalanceSeed): Promise<void> {
  await page.evaluate(async (balanceSeed) => {
    const seedDescriptorBalance = window.__e2eSeedDescriptorBalance
    if (seedDescriptorBalance == null) {
      throw new Error('Descriptor balance seed is not installed')
    }
    await seedDescriptorBalance(balanceSeed)
  }, seed)
}

test.describe('Delete all app data', () => {
  test('shows mainnet sums for three wallets, then leaves none', async ({ page }) => {
    test.setTimeout(300_000)

    await createWalletViaUI(page)
    await renameActiveWallet(page, ALPHA_WALLET_NAME)

    await createAdditionalWalletViaUI(page)
    await renameActiveWallet(page, BETA_WALLET_NAME)

    await createAdditionalWalletViaUI(page)
    await renameActiveWallet(page, GAMMA_WALLET_NAME)

    await seedDescriptorBalance(page, {
      walletName: ALPHA_WALLET_NAME,
      network: 'bitcoin',
      addressType: AddressType.Taproot,
      amountSats: 100_000,
    })
    await seedDescriptorBalance(page, {
      walletName: BETA_WALLET_NAME,
      network: 'bitcoin',
      addressType: AddressType.Taproot,
      amountSats: 20_000,
    })
    await seedDescriptorBalance(page, {
      walletName: BETA_WALLET_NAME,
      network: 'bitcoin',
      addressType: AddressType.SegWit,
      amountSats: 60_000,
    })
    await seedDescriptorBalance(page, {
      walletName: GAMMA_WALLET_NAME,
      network: 'mutinynet',
      addressType: AddressType.Taproot,
      amountSats: 200_000,
    })

    await clickDrawerNavLink(page, 'Settings')
    await page
      .getByRole('navigation', { name: 'Settings' })
      .getByRole('link', { name: 'Security' })
      .click()
    await expect(page.getByRole('heading', { name: 'Security' })).toBeVisible()

    await page.getByRole('button', { name: 'Delete all app data' }).click()
    const riskDialog = page.getByRole('dialog', { name: 'Delete all local app data?' })
    await expect(riskDialog).toBeVisible()
    await riskDialog
      .getByRole('checkbox', { name: 'I understand this cannot be undone' })
      .check()
    await riskDialog.getByRole('button', { name: 'Continue' }).click()

    const mainnetDialog = page.getByRole('dialog', { name: 'Mainnet bitcoin may be at risk' })
    await expect(mainnetDialog).toBeVisible({ timeout: 60_000 })
    const mainnetRows = mainnetDialog.getByRole('listitem')
    await expect(mainnetRows).toHaveCount(2)
    await expect(mainnetRows.filter({ hasText: ALPHA_WALLET_NAME })).toContainText('100000')
    await expect(mainnetRows.filter({ hasText: ALPHA_WALLET_NAME })).toContainText('0.00100000')
    await expect(mainnetRows.filter({ hasText: BETA_WALLET_NAME })).toContainText('80000')
    await expect(mainnetRows.filter({ hasText: BETA_WALLET_NAME })).toContainText('0.00080000')
    await expect(mainnetDialog.getByText(GAMMA_WALLET_NAME)).toHaveCount(0)
    await expect(mainnetDialog.getByText('200000')).toHaveCount(0)

    const reloaded = page.waitForEvent('load')
    await mainnetDialog
      .getByRole('button', { name: 'I have verified my seed phrase backups' })
      .click()
    await reloaded

    await page.goto('/wallet')
    await expect(page.getByRole('button', { name: 'Create New Wallet' })).toBeVisible({
      timeout: 60_000,
    })
    await expect(page.getByText(ALPHA_WALLET_NAME)).toHaveCount(0)
    await expect(page.getByText(BETA_WALLET_NAME)).toHaveCount(0)
    await expect(page.getByText(GAMMA_WALLET_NAME)).toHaveCount(0)
  })
})
