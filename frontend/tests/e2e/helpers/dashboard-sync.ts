import { expect, type Page } from '@playwright/test'

const isCi = !!process.env.CI

/** Extra headroom on CI: runners are slower and Playwright may use two workers. */
const SYNC_FINISH_TIMEOUT_MS = isCi ? 90_000 : 60_000

function syncControlTimeoutMs(override?: number): number {
  if (override !== undefined) return override
  return SYNC_FINISH_TIMEOUT_MS
}

const ONCHAIN_SYNC_BUTTON = 'Sync on-chain'
const LIGHTNING_SYNC_BUTTON = 'Sync Lightning'

/**
 * The on-chain rail sync control is visible on the dashboard balance card but disabled
 * while that rail's `syncPhase === 'syncing'` (e.g. after a network switch).
 * Lightning and Arkade have separate controls (`Sync Lightning`, `Sync Arkade`).
 */
export async function waitForOnchainRailSyncButtonEnabled(
  page: Page,
  /** Defaults to CI-aware syncControlTimeoutMs (same as post-Sync idle on CI) unless overridden. */
  timeout = syncControlTimeoutMs(),
): Promise<void> {
  const syncButton = page.getByTestId('rail-sync-onchain')
  await expect(syncButton).toBeVisible({ timeout })
  await expect(syncButton).toBeEnabled({ timeout })
}

/**
 * Waits until the on-chain rail leaves "Syncing…".
 * The sync-error banner may still be visible. Use before leaving a public network
 * whose Esplora outage must not fail the test.
 */
export async function waitForOnchainRailSyncAttemptFinished(
  page: Page,
  timeout = syncControlTimeoutMs(),
): Promise<void> {
  const syncButton = page.getByTestId('rail-sync-onchain')
  await expect(syncButton).toBeVisible({ timeout })
  await expect(syncButton).not.toHaveText(/Syncing/i, { timeout })
}

/**
 * Waits until the on-chain rail is idle: sync control not showing "Syncing…" and no
 * on-chain sync-error banner. Use after import/create and after network/address switches
 * when that sync is required to succeed.
 */
export async function waitForOnchainRailNotSyncing(
  page: Page,
  timeout = syncControlTimeoutMs(),
): Promise<void> {
  await waitForOnchainRailSyncAttemptFinished(page, timeout)
  const syncErrorBanner = page.getByTestId('wallet-sync-error-banner-onchain')
  try {
    await expect(syncErrorBanner).not.toBeVisible({ timeout })
  } catch (error) {
    const bannerText = (await syncErrorBanner.innerText().catch(() => ''))
      .replace(/\s+/g, ' ')
      .trim()
    const detail =
      bannerText.length > 0
        ? `On-chain sync error banner stayed visible: ${bannerText}`
        : 'On-chain sync error banner stayed visible'
    throw new Error(detail, { cause: error })
  }
}

/** @deprecated Use waitForOnchainRailSyncButtonEnabled */
export async function waitForDashboardSyncButtonEnabled(
  page: Page,
  timeout = syncControlTimeoutMs(),
): Promise<void> {
  await waitForOnchainRailSyncButtonEnabled(page, timeout)
}

/**
 * Runs one full manual on-chain sync: enabled Sync on-chain → Syncing… → idle again.
 * Fails when the on-chain sync-error banner is visible (idle button alone is not success).
 */
export async function runDashboardSyncUntilIdle(page: Page): Promise<void> {
  const syncButton = page.getByTestId('rail-sync-onchain')
  await waitForOnchainRailSyncButtonEnabled(page)
  await syncButton.click()
  await expect(syncButton).toHaveText(/Syncing/i, { timeout: 10_000 })
  await expect(syncButton).toHaveText(ONCHAIN_SYNC_BUTTON, {
    timeout: SYNC_FINISH_TIMEOUT_MS,
  })
  await expect(syncButton).toBeEnabled({ timeout: SYNC_FINISH_TIMEOUT_MS })
  await expect(page.getByTestId('wallet-sync-error-banner-onchain')).not.toBeVisible({
    timeout: 5_000,
  })
}

const ONCHAIN_FULL_RESCAN_BUTTON = 'Full rescan'

/**
 * Runs dashboard full rescan (testnet/signet/mainnet when exposed).
 */
export async function runOnchainFullRescanUntilIdle(page: Page): Promise<void> {
  const rescanButton = page.getByTestId('rail-sync-onchain-full-rescan')
  await expect(rescanButton).toBeVisible({ timeout: syncControlTimeoutMs() })
  await expect(rescanButton).toBeEnabled({ timeout: syncControlTimeoutMs() })
  await rescanButton.click()
  await expect(rescanButton).toHaveText(/Scanning/i, { timeout: 10_000 })
  await expect(rescanButton).toHaveText(ONCHAIN_FULL_RESCAN_BUTTON, {
    timeout: SYNC_FINISH_TIMEOUT_MS,
  })
  await expect(rescanButton).toBeEnabled({ timeout: SYNC_FINISH_TIMEOUT_MS })
}

/** Runs manual Lightning sync on the dashboard (NWC history + balances). */
export async function runLightningRailSyncUntilIdle(page: Page): Promise<void> {
  const syncButton = page.getByTestId('rail-sync-lightning')
  await expect(syncButton).toBeVisible({ timeout: syncControlTimeoutMs() })
  await expect(syncButton).toBeEnabled({ timeout: syncControlTimeoutMs() })
  await syncButton.click()
  await expect(syncButton).toHaveText(/Syncing/i, { timeout: 10_000 })
  await expect(syncButton).toHaveText(LIGHTNING_SYNC_BUTTON, {
    timeout: SYNC_FINISH_TIMEOUT_MS,
  })
  await expect(syncButton).toBeEnabled({ timeout: SYNC_FINISH_TIMEOUT_MS })
}
