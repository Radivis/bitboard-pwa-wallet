import { type Page, expect } from '@playwright/test'

/**
 * The wallet row is optimistic and appears before the encrypted payload is saved.
 * Lightning calls made in that window read the previous payload and fail.
 */
export async function waitForLightningWalletConnected(
  page: Page,
  label: string,
): Promise<void> {
  await expect(page.getByText(`Lightning wallet "${label}" connected`)).toBeVisible({
    timeout: 15_000,
  })
  await expect(page.getByRole('button', { name: new RegExp(`^${label}\\b`) })).toBeVisible()
}
