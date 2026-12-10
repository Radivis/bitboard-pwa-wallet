import { type Page, expect } from '@playwright/test'
import { satsFromFirstFormattedBitcoinDisplayInRoot } from './bitcoin-amount-display'
import { goToWalletTab } from './wallet-nav'
import { E2E_ARKADE_MOCK_DEFAULT_BALANCE_SATS } from '@/lib/arkade/e2e/arkade-operator-mock-state'
import {
  SOFT_GAP_CONFIRM_TITLE,
  SOFT_GAP_GENERATE_LABEL,
} from '@/lib/wallet/receive-gap-surface'

/** Mock ASP E2E happy path is ~5–15s; allow headroom for CI WASM cold start. */
const ARKADE_MOCK_UI_TIMEOUT_MS = process.env.CI ? 60_000 : 30_000

export async function waitForArkadeBalanceCard(
  page: Page,
  timeout = ARKADE_MOCK_UI_TIMEOUT_MS,
): Promise<void> {
  await expect(page.getByTestId('dashboard-arkade-balance-card')).toBeVisible({ timeout })
}

/** Wait until Arkade load lifecycle reaches `loaded`. */
export async function waitForArkadeLoadReady(
  page: Page,
  timeout = ARKADE_MOCK_UI_TIMEOUT_MS,
): Promise<void> {
  const card = page.getByTestId('dashboard-arkade-balance-card')
  await expect(card).toBeVisible({ timeout })

  await expect
    .poll(
      async () => {
        const loadPhase = await card.getAttribute('data-rail-arkade-load')
        if (loadPhase === 'loaded') return 'loaded'
        if (loadPhase === 'load-error') {
          const banner = page.getByTestId('wallet-load-error-banner-arkade')
          const message = ((await banner.textContent()) ?? 'unknown').trim()
          throw new Error(`Arkade session failed to open: ${message}`)
        }
        return loadPhase
      },
      { timeout, intervals: [250, 500, 1000, 2000] },
    )
    .toBe('loaded')
}

/** Assert Arkade load-error banner is visible (session open failure). */
export async function expectArkadeLoadErrorBanner(
  page: Page,
  timeout = ARKADE_MOCK_UI_TIMEOUT_MS,
): Promise<void> {
  await expect(page.getByTestId('wallet-load-error-banner-arkade')).toBeVisible({ timeout })
}

/** Assert Arkade sync-error banner is visible (operator sync failure with loaded session). */
export async function expectArkadeSyncErrorBanner(
  page: Page,
  timeout = ARKADE_MOCK_UI_TIMEOUT_MS,
): Promise<void> {
  await expect(page.getByTestId('wallet-sync-error-banner-arkade')).toBeVisible({ timeout })
}

/**
 * Session is open and balance UI is visible. Does not wait for post-load operator sync —
 * use {@link waitForArkadeMockDashboardBalance} when asserting mock ASP fixture balances.
 */
export async function expectArkadeBalanceNotEmptySession(
  page: Page,
  timeout = ARKADE_MOCK_UI_TIMEOUT_MS,
): Promise<void> {
  await waitForArkadeLoadReady(page, timeout)
  await waitForArkadeBalanceCard(page, timeout)
  await expect(page.getByTestId('dashboard-arkade-balance-amount')).toBeVisible({ timeout })
}

/** Load + post-load operator sync; balance matches mock ASP fixture (default 42_000 sats). */
export async function waitForArkadeMockDashboardBalance(
  page: Page,
  expectedSats = E2E_ARKADE_MOCK_DEFAULT_BALANCE_SATS,
  timeout = ARKADE_MOCK_UI_TIMEOUT_MS,
): Promise<void> {
  await expectArkadeBalanceNotEmptySession(page, timeout)
  await waitForDashboardArkadeBalanceSats(page, expectedSats, timeout)
}

export async function waitForArkadeActivityLoaded(
  page: Page,
  timeout = ARKADE_MOCK_UI_TIMEOUT_MS,
): Promise<void> {
  await expect(page.getByText('Loading Arkade activity…')).not.toBeVisible({ timeout })
}

export async function readDashboardArkadeBalanceSats(page: Page): Promise<number> {
  const amountLocator = page.getByTestId('dashboard-arkade-balance-amount')
  await expect(amountLocator).toBeVisible({ timeout: 15_000 })
  const sats = await satsFromFirstFormattedBitcoinDisplayInRoot(amountLocator)
  if (sats == null) {
    throw new Error('Could not parse Arkade balance from dashboard')
  }
  return sats
}

/**
 * Headline spendable minus boarding that is still on-chain.
 * A settled board shows up here; an unspent boarding UTXO does not.
 */
export async function readDashboardArkadeOffchainSpendableSats(page: Page): Promise<number> {
  const headlineSats = await readDashboardArkadeBalanceSats(page)
  const boardingSpendable = page.getByTestId('arkade-balance-boarding-spendable')
  if (!(await boardingSpendable.isVisible())) {
    return headlineSats
  }
  const boardingSats = await satsFromFirstFormattedBitcoinDisplayInRoot(boardingSpendable)
  return Math.max(0, headlineSats - (boardingSats ?? 0))
}

export async function waitForArkadeSyncIdle(
  page: Page,
  timeout = ARKADE_MOCK_UI_TIMEOUT_MS,
): Promise<void> {
  await expect(page.locator('[data-rail-arkade-sync="not-syncing"]')).toBeVisible({
    timeout,
  })
}

const ARKADE_RAIL_SYNC_OBSERVED_FLAG = '__e2eObservedArkadeRailSync'

/** Clicks per-rail Sync Arkade and waits until operator sync finishes. */
export async function triggerArkadeRailSync(
  page: Page,
  timeout = ARKADE_MOCK_UI_TIMEOUT_MS,
): Promise<void> {
  await goToWalletTab(page, 'Dashboard')
  await waitForArkadeLoadReady(page, timeout)

  const balanceCard = page.getByTestId('dashboard-arkade-balance-card')
  const syncButton = page.getByTestId('rail-sync-arkade')
  await expect(async () => {
    if (await syncButton.isVisible()) {
      return
    }
    const loadPhase = await balanceCard.getAttribute('data-rail-arkade-load')
    throw new Error(
      `rail-sync-arkade not visible (url=${page.url()}, arkade load=${loadPhase ?? 'card missing'})`,
    )
  }).toPass({ timeout })
  await expect(syncButton).toBeEnabled({ timeout })
  await page.evaluate((flagName) => {
    delete (window as unknown as Record<string, unknown>)[flagName]
  }, ARKADE_RAIL_SYNC_OBSERVED_FLAG)
  await syncButton.click()
  // A node-side poll can read `not-syncing` before React paints `syncing` and
  // return while the click's sync is still running. Observe the phase inside
  // the page so the wait covers the whole sync.
  await page.waitForFunction(
    (flagName) => {
      const syncPhase = document
        .querySelector('[data-testid="dashboard-arkade-balance-card"]')
        ?.getAttribute('data-rail-arkade-sync')
      const pageWindow = window as unknown as Record<string, unknown>
      if (syncPhase != null && syncPhase !== 'not-syncing') {
        pageWindow[flagName] = true
      }
      return pageWindow[flagName] === true && syncPhase === 'not-syncing'
    },
    ARKADE_RAIL_SYNC_OBSERVED_FLAG,
    { timeout },
  )
}

/** Live WASM SDK persistence JSON (e.g. Rust regtest boarded-wallet fixture export). */
export async function exportBoardedWalletSdkPersistenceJson(page: Page): Promise<string> {
  await page.waitForFunction(
    () => typeof window.__e2eExportBoardedWalletSdkPersistenceJson === 'function',
    undefined,
    { timeout: 15_000 },
  )
  return page.evaluate(async () => {
    const exportFn = window.__e2eExportBoardedWalletSdkPersistenceJson
    if (exportFn == null) {
      throw new Error(
        '__e2eExportBoardedWalletSdkPersistenceJson not available (DEV + VITE_E2E_ARKADE_REGTEST required)',
      )
    }
    return exportFn()
  })
}

/** Receive route search param — avoids flaky mode-toggle clicks in E2E. */
async function navigateToReceiveArkadeMode(page: Page): Promise<void> {
  const hasE2eNavigate = await page.evaluate(
    () =>
      typeof (window as unknown as { __e2eNavigateToReceiveArkade?: () => Promise<void> })
        .__e2eNavigateToReceiveArkade === 'function',
  )
  if (hasE2eNavigate) {
    await page.evaluate(async () => {
      await (
        window as unknown as { __e2eNavigateToReceiveArkade: () => Promise<void> }
      ).__e2eNavigateToReceiveArkade()
    })
    return
  }
  await page.goto('/wallet/receive?mode=arkade')
}

async function waitForReceiveArkadePageReady(
  page: Page,
  timeout = ARKADE_MOCK_UI_TIMEOUT_MS,
): Promise<void> {
  const hasMockControl = await page.evaluate(() => window.__E2E_ARKADE__ != null)
  if (hasMockControl) {
    await waitForArkadeWasmSessionReady(page, timeout)
    return
  }
  await waitForReceiveArkadeAddressReady(page, timeout)
}

export async function goToReceiveArkadeMode(page: Page): Promise<void> {
  await navigateToReceiveArkadeMode(page)
  await expect(page.getByRole('heading', { name: 'Receive on Arkade' })).toBeVisible({
    timeout: 15_000,
  })
  await waitForReceiveArkadePageReady(page)
}

export async function clickArkadeGenerateNewAddress(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { name: 'Receive on Arkade' })).toBeVisible({
    timeout: 15_000,
  })
  await waitForReceiveArkadeAddressReady(page)
  const generateButton = page.getByTestId('arkade-generate-new-address')
  await expect(generateButton).toBeEnabled({ timeout: 15_000 })
  await generateButton.click()
  await confirmArkadeSoftGapDialogWhenOpen(page)
}

/**
 * A paid current key reveals immediately. An unused current key opens the soft
 * confirm. The hard opt-in is left for a person to accept.
 */
async function confirmArkadeSoftGapDialogWhenOpen(page: Page): Promise<void> {
  const softDialog = page.getByRole('dialog', { name: SOFT_GAP_CONFIRM_TITLE })
  const generatedToast = page.getByText('New Arkade address generated')
  const toastAlreadyVisible = await generatedToast.isVisible().catch(() => false)
  const dialogReady = softDialog
    .waitFor({ state: 'visible', timeout: 15_000 })
    .then(() => 'dialog' as const)
    .catch(() => 'dialog-timeout' as const)
  const toastReady = toastAlreadyVisible
    ? new Promise<'toast-timeout'>((resolve) => {
        setTimeout(() => resolve('toast-timeout'), 15_000)
      })
    : generatedToast
        .waitFor({ state: 'visible', timeout: 15_000 })
        .then(() => 'toast' as const)
        .catch(() => 'toast-timeout' as const)
  const outcome = await Promise.race([dialogReady, toastReady])
  if (outcome !== 'dialog') return
  await softDialog.getByRole('button', { name: SOFT_GAP_GENERATE_LABEL, exact: true }).click()
}

/** Wait until `offchain_next_derivation_index` advances after Generate New Address. */
export async function clickArkadeGenerateNewAddressAndWaitForIndexAdvance(
  page: Page,
  previousIndex: number,
  timeout = ARKADE_MOCK_UI_TIMEOUT_MS,
): Promise<number> {
  await clickArkadeGenerateNewAddress(page)
  let nextIndex = previousIndex
  await expect(async () => {
    nextIndex = (
      await page.evaluate(() => window.__E2E_ARKADE__!.readReceiveDebugSnapshot())
    ).offchainNextDerivationIndex
    expect(nextIndex).toBeGreaterThan(previousIndex)
  }).toPass({ timeout })
  return nextIndex
}

export async function waitForReceiveArkadeAddressReady(
  page: Page,
  timeout = ARKADE_MOCK_UI_TIMEOUT_MS,
): Promise<void> {
  await expect(page.getByText('Loading address…')).not.toBeVisible({ timeout })
  await expect(async () => {
    const address =
      (await page.getByTestId('arkade-receive-address').textContent())?.trim() ?? ''
    if (!address.startsWith('tark1') && !address.startsWith('ark1')) {
      throw new Error(`Arkade receive address not ready: "${address}"`)
    }
  }).toPass({ timeout })
  await expect(page.getByRole('button', { name: 'Copy address' })).toBeEnabled({
    timeout: 10_000,
  })
}

/** Unlock starts Arkade load in the background — wait before Receive assertions. */
export async function waitForDashboardArkadeSessionAfterUnlock(
  page: Page,
  timeout = ARKADE_MOCK_UI_TIMEOUT_MS,
): Promise<void> {
  await goToWalletTab(page, 'Dashboard')
  await waitForArkadeLoadReady(page, timeout)
  await waitForArkadeWasmSessionReady(page, timeout)
}

/**
 * Like {@link waitForDashboardArkadeSessionAfterUnlock} but does not require balance UI —
 * use when the test only asserts receive-address persistence (balance query may lag).
 */
export async function waitForArkadeWorkerReadyAfterUnlock(
  page: Page,
  timeout = ARKADE_MOCK_UI_TIMEOUT_MS,
): Promise<void> {
  await goToWalletTab(page, 'Dashboard')
  await waitForArkadeLoadReady(page, timeout)
  await waitForArkadeBalanceCard(page, timeout)
  await waitForArkadeWasmSessionReady(page, timeout)
}

/** Unlock starts Arkade session open in the background; wait before WASM diagnostics or Receive. */
export async function waitForArkadeWasmSessionReady(
  page: Page,
  timeout = ARKADE_MOCK_UI_TIMEOUT_MS,
): Promise<void> {
  await expect(async () => {
    await page.evaluate(() => window.__E2E_ARKADE__!.readReceiveDebugSnapshot())
  }).toPass({ timeout })
}

export async function readReceiveArkadeAddress(page: Page): Promise<string> {
  await waitForReceiveArkadeAddressReady(page)
  const addressLocator = page.getByTestId('arkade-receive-address')
  await expect(addressLocator).toBeVisible({ timeout: 15_000 })
  await expect(addressLocator).not.toHaveText(/^Loading/, { timeout: 15_000 })
  const address = (await addressLocator.textContent())?.trim() ?? ''
  if (!address.startsWith('tark1') && !address.startsWith('ark1')) {
    throw new Error(`Expected Arkade receive address, got: ${address}`)
  }
  return address
}

/**
 * Amount text for `#send-amount`. Placeholders match `amountInputPlaceholderForUnit`.
 * Arkade send hides the unit selector, and the unset unit is sat, so a BTC decimal
 * such as `0.00080000` is rejected and leaves Send disabled.
 */
function sendAmountInputTextForPlaceholder(
  amountSats: number,
  placeholder: string | null,
): string {
  switch (placeholder) {
    case '0':
      return String(amountSats)
    case '0.000':
      return (amountSats / 1_000).toFixed(3)
    case '0.00':
      return (amountSats / 100).toFixed(2)
    case '0.00000':
      return (amountSats / 100_000).toFixed(5)
    case '0.00000000':
      return (amountSats / 100_000_000).toFixed(8)
    default:
      return String(amountSats)
  }
}

async function fillSendAmountForActiveUnit(
  page: Page,
  amountSats: number,
): Promise<string> {
  const amountInput = page.locator('#send-amount')
  const amountText = sendAmountInputTextForPlaceholder(
    amountSats,
    await amountInput.getAttribute('placeholder'),
  )
  await amountInput.fill(amountText)
  await expect(amountInput).toHaveValue(amountText)
  return amountText
}

/** Arkade offchain send from the Send tab (no on-chain review step). */
export async function sendArkadeOffchainPayment(
  page: Page,
  options: { recipientAddress: string; amountSats: number; timeout?: number },
): Promise<void> {
  const timeout = options.timeout ?? ARKADE_MOCK_UI_TIMEOUT_MS
  // Operator sync control is on the Dashboard rail card, not Send.
  await triggerArkadeRailSync(page, timeout)
  await waitForDashboardArkadeBalanceAtLeast(page, options.amountSats, timeout)
  await goToWalletTab(page, 'Send')
  await page.locator('#recipient-address').fill(options.recipientAddress)
  await expect(page.getByRole('heading', { name: 'Send on Arkade' })).toBeVisible({ timeout })

  const sendButton = page.getByRole('button', { name: 'Send on Arkade' })

  await expect(async () => {
    const amountText = await fillSendAmountForActiveUnit(page, options.amountSats)
    await expect(page.getByRole('heading', { name: 'Send on Arkade' })).toBeVisible({ timeout: 5_000 })
    if (await sendButton.isDisabled()) {
      await goToWalletTab(page, 'Dashboard')
      await triggerArkadeRailSync(page, timeout)
      await waitForDashboardArkadeBalanceAtLeast(page, options.amountSats, timeout)
      await goToWalletTab(page, 'Send')
      await page.locator('#recipient-address').fill(options.recipientAddress)
      const amountTextAfterSync = await fillSendAmountForActiveUnit(page, options.amountSats)
      throw new Error(
        `Send on Arkade still disabled after sync (amountSats=${options.amountSats}, amountText=${amountTextAfterSync}, previousAmountText=${amountText})`,
      )
    }
  }).toPass({ timeout })
  await sendButton.click()
  await expect(page.getByText(/Arkade payment sent/i)).toBeVisible({ timeout })
}

export async function waitForDashboardArkadeBalanceSats(
  page: Page,
  expectedSats: number,
  timeout = ARKADE_MOCK_UI_TIMEOUT_MS,
): Promise<void> {
  await expect(async () => {
    expect(await readDashboardArkadeBalanceSats(page)).toBe(expectedSats)
  }).toPass({ timeout })
}

/** Live regtest: balance varies with boarded amount; assert a positive floor only. */
export async function waitForDashboardArkadeBalanceAtLeast(
  page: Page,
  minSats: number,
  timeout = ARKADE_MOCK_UI_TIMEOUT_MS,
): Promise<void> {
  await expect(async () => {
    expect(await readDashboardArkadeBalanceSats(page)).toBeGreaterThanOrEqual(minSats)
  }).toPass({ timeout })
}

/**
 * Same floor as {@link waitForDashboardArkadeBalanceAtLeast}, ignoring boarding sats that are
 * still inside the headline. A just-settled board can show both the new VTXO and the boarding
 * output until the next scan sees that output spent.
 */
export async function waitForDashboardArkadeOffchainSpendableAtLeast(
  page: Page,
  minSats: number,
  timeout = ARKADE_MOCK_UI_TIMEOUT_MS,
): Promise<void> {
  await expect(async () => {
    expect(await readDashboardArkadeOffchainSpendableSats(page)).toBeGreaterThanOrEqual(minSats)
  }).toPass({ timeout })
}
