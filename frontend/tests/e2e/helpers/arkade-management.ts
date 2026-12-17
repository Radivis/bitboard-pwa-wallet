import { type Page, expect } from '@playwright/test'
import {
  openSettingsFeaturesTab,
  openSettingsMainTab,
  clickSettingsNetworkButton,
  waitForSettingsNetworkSwitchComplete,
  waitForSettingsNetworkModeButtonSelected,
} from './settings-waits'
import { enableArkadeFeature } from './arkade-settings'
import { importWalletViaUI, TEST_PASSWORD } from './wallet-setup'
import { goToWalletTab } from './wallet-nav'
import {
  fundRegtestAddress,
  fundRegtestWalletReceiveAddress,
  waitForConfirmedBalance,
} from './regtest'
import { clickDrawerNavLink } from './drawer-nav'
import { designOnOffGroup, turnDesignOnOffOn } from './design-on-off-switch'
import {
  waitForArkadeLoadReady,
  readDashboardArkadeOffchainSpendableSats,
  triggerArkadeRailSync,
} from './dashboard-arkade'

const REGTEST_NETWORK_SWITCH_TIMEOUT_MS = process.env.CI ? 90_000 : 60_000

export async function enableRegtestDeveloperMode(page: Page): Promise<void> {
  await clickDrawerNavLink(page, 'Settings')
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
  await openSettingsFeaturesTab(page)
  await turnDesignOnOffOn(designOnOffGroup(page, 'Enable Regtest mode for developers'))
  await openSettingsMainTab(page)
}

export async function switchToRegtestNetwork(page: Page): Promise<void> {
  await clickSettingsNetworkButton(page, 'Regtest')
  await waitForSettingsNetworkModeButtonSelected(
    page,
    'Regtest',
    REGTEST_NETWORK_SWITCH_TIMEOUT_MS,
  )
  await waitForSettingsNetworkSwitchComplete(page, REGTEST_NETWORK_SWITCH_TIMEOUT_MS)
}

export async function goToArkadeManagementPanel(page: Page): Promise<void> {
  await goToWalletTab(page, 'Management')
  await expect(page.getByRole('heading', { name: 'Management' })).toBeVisible()
  await expect(page.locator('[data-infomode-id="arkade-management-panel"]')).toHaveText(
    'Arkade',
    { timeout: 60_000 },
  )
}

/**
 * Import deterministic wallet, enable regtest + Arkade, wait for Arkade session.
 *
 * Arkade must be enabled **before** switching to regtest so
 * `refreshArkadeSessionAfterNetworkSwitch` opens a session (same order as mock E2E:
 * enable Arkade → switch network).
 */
export async function setupRegtestArkadeWallet(
  page: Page,
  mnemonic: string,
): Promise<void> {
  await importWalletViaUI(page, mnemonic, TEST_PASSWORD)
  await enableRegtestDeveloperMode(page)
  await enableArkadeFeature(page)
  await switchToRegtestNetwork(page)
  await goToWalletTab(page, 'Dashboard')
  await waitForArkadeLoadReady(page, 120_000)
}

export async function goToArkadeBoardPage(page: Page): Promise<void> {
  await goToWalletTab(page, 'Dashboard')
  await waitForArkadeLoadReady(page)
  await page
    .getByTestId('dashboard-arkade-balance-card')
    .getByRole('link', { name: 'Board', exact: true })
    .click()
  await expect(page.getByRole('heading', { name: 'Board', exact: true })).toBeVisible()
}

export async function readBoardingAddress(page: Page): Promise<string> {
  await goToArkadeBoardPage(page)
  const addressField = page.getByRole('textbox', { name: 'Boarding address' })
  await expect
    .poll(async () => (await addressField.inputValue()).trim(), {
      timeout: 60_000,
      intervals: [500, 1000, 2000],
    })
    .toMatch(/^bcrt1/)
  return (await addressField.inputValue()).trim()
}

/**
 * arkd v0.9.15 `validateBoardingInput` adds `exitDelay.Seconds()` to the confirmation
 * timestamp. For a block delay, `SECONDS_PER_BLOCK` is 1, so `.env.regtest`'s
 * `ARKD_BOARDING_EXIT_DELAY=180` is a 180s cooperative window. Ready must show well
 * inside that window so the settle round can still register.
 */
const BOARDING_COOPERATIVE_SETTLE_BUDGET_MS = 60_000
const BOARDING_SETTLE_TIMEOUT_MS = 300_000
const BOARDING_SETTLE_POLL_MS = 250
const BOARDING_SETTLE_CLICK_COOLDOWN_MS = 2_000

/** Sats shown on the board page's "Ready to settle" line. `0` is not a positive amount. */
function readyToSettleSats(readyText: string): number {
  const match = readyText.match(/Ready to settle:\s*(\d+)/)
  if (match == null) {
    return 0
  }
  return Number(match[1])
}

/** Cooperative window already closed. Retrying the settle button cannot recover this. */
class BoardingSettleWindowClosedError extends Error {}

function unilateralExitOnlySats(lineText: string): number {
  const match = lineText.match(/Unilateral exit only:\s*([\d,]+)/)
  if (match == null) {
    return 0
  }
  return Number(match[1].replace(/,/g, ''))
}

export async function settleBoardingUtxo(page: Page, _boardSats: number): Promise<void> {
  let lastSettleClickAt = 0
  const deadline = Date.now() + BOARDING_SETTLE_TIMEOUT_MS
  let lastMessage = 'Waiting for a boarding UTXO to be ready to settle'

  while (Date.now() < deadline) {
    try {
      await advanceBoardingSettle(page, () => lastSettleClickAt, (clickedAt) => {
        lastSettleClickAt = clickedAt
      })
      return
    } catch (error) {
      if (error instanceof BoardingSettleWindowClosedError) {
        throw error
      }
      lastMessage = error instanceof Error ? error.message : String(error)
    }
    await page.waitForTimeout(BOARDING_SETTLE_POLL_MS)
  }

  throw new Error(lastMessage)
}

async function waitUntilBoardingUtxoReadyToSettle(page: Page): Promise<void> {
  const deadline = Date.now() + BOARDING_COOPERATIVE_SETTLE_BUDGET_MS
  let lastReadyText = ''

  while (Date.now() < deadline) {
    const expiredLine = page.locator('li').filter({ hasText: 'Unilateral exit only:' })
    const expiredText = ((await expiredLine.textContent()) ?? '').trim()
    if (unilateralExitOnlySats(expiredText) > 0) {
      throw new BoardingSettleWindowClosedError(
        `Boarding UTXO left cooperative settle window before it was ready: ${expiredText}`,
      )
    }

    const readyLine = page.locator('li').filter({ hasText: 'Ready to settle:' })
    lastReadyText = ((await readyLine.textContent()) ?? '').trim()
    if (readyToSettleSats(lastReadyText) > 0) {
      return
    }
    await page.waitForTimeout(BOARDING_SETTLE_POLL_MS)
  }

  throw new Error(
    `Boarding UTXO was not ready to settle within ${BOARDING_COOPERATIVE_SETTLE_BUDGET_MS}ms of Esplora confirmation (${lastReadyText})`,
  )
}

async function advanceBoardingSettle(
  page: Page,
  lastSettleClickAt: () => number,
  recordSettleClick: (clickedAt: number) => void,
): Promise<void> {
  const isSettling = await page.getByRole('button', { name: 'Settling…' }).isVisible()
  const isProcessingBoard = await page
    .getByText(/The Arkade server is processing your boarding/)
    .isVisible()
  const isWaitingOperator = await page.getByText('Waiting for Arkade operator').isVisible()
  const pendingIntentBanner = page.getByTestId('arkade-pending-batch-intent-banner')
  const settleButton = page.getByRole('button', { name: 'Settle boarding UTXO' })
  const readyLine = page.locator('li').filter({ hasText: 'Ready to settle:' })
  const readyText = (await readyLine.textContent()) ?? ''
  const readySats = readyToSettleSats(readyText)

  if (
    isSettling ||
    isProcessingBoard ||
    isWaitingOperator ||
    (await pendingIntentBanner.isVisible())
  ) {
    throw new Error('Boarding settle still in progress')
  }

  if (
    (await page.getByText('Boarding settlement completed').isVisible()) ||
    (await page.getByText('Boarding settlement submitted to operator').isVisible())
  ) {
    return
  }

  const expiredLine = page.locator('li').filter({ hasText: 'Unilateral exit only:' })
  const expiredText = ((await expiredLine.textContent()) ?? '').trim()
  if (unilateralExitOnlySats(expiredText) > 0) {
    throw new BoardingSettleWindowClosedError(
      `Boarding UTXO left cooperative settle window: ${expiredText}`,
    )
  }

  const errorToast = page.locator('[data-sonner-toast]').filter({
    hasText: /failed|error|timed out|expired/i,
  })
  if (await errorToast.first().isVisible()) {
    const message = ((await errorToast.first().textContent()) ?? 'unknown').trim()
    throw new Error(`Boarding settle failed: ${message}`)
  }

  const settleClickCooldownElapsed =
    Date.now() - lastSettleClickAt() > BOARDING_SETTLE_CLICK_COOLDOWN_MS
  if (readySats > 0 && settleClickCooldownElapsed && (await settleButton.isEnabled())) {
    await settleButton.click()
    recordSettleClick(Date.now())
    throw new Error('Boarding settle started')
  }

  if (lastSettleClickAt() > 0) {
    throw new Error(`Boarding settle still in progress (${readyText.trim()})`)
  }

  throw new Error(`Waiting for a boarding UTXO to be ready to settle (${readyText.trim()})`)
}

export async function fundAndBoardToArkade(
  page: Page,
  boardSats: number,
): Promise<void> {
  const boardingAddress = await readBoardingAddress(page)
  await fundRegtestAddress(boardingAddress, boardSats)
  await waitForConfirmedBalance(boardingAddress, boardSats, 20_000)
  // Window starts at the confirmation block time, which is before Esplora reports it.
  // Stay on the board page so its status poll can see the UTXO without a dashboard
  // scan or a reload (reload locks the wallet).
  await waitUntilBoardingUtxoReadyToSettle(page)
  await settleBoardingUtxo(page, boardSats)
  await goToWalletTab(page, 'Dashboard')
  await triggerArkadeRailSync(page, 120_000)
  const minOffchainSats = boardSats - Math.ceil(boardSats * 0.02)
  await expect(async () => {
    await triggerArkadeRailSync(page, 120_000)
    const offchainSats = await readDashboardArkadeOffchainSpendableSats(page)
    expect(offchainSats).toBeGreaterThanOrEqual(minOffchainSats)
  }).toPass({ timeout: 120_000 })
}

/**
 * Fund the unilateral-exit bumper wallet by sending on-chain BTC to the address the open Unilateral
 * exit dialog displays.
 *
 * The bumper is the Arkade client's own BIP84 on-chain wallet, which is a different descriptor from
 * the app's main (Taproot) receive wallet — funding the receive address never reaches it. The fee
 * estimate re-syncs this wallet on read, so once the funding confirms the "Start unroll" gate clears
 * the next time a candidate's estimate runs.
 *
 * Requires the unilateral exit control page to be open (bumper address in sidebar).
 */
export async function ensureOnChainBumperFunds(page: Page, sats: number): Promise<void> {
  const bumperAddressEl = page.getByTestId('arkade-bumper-address')
  await expect(bumperAddressEl).toBeVisible({ timeout: 60_000 })
  const address = (await bumperAddressEl.textContent())?.trim()
  if (!address?.startsWith('bcrt1')) {
    throw new Error(`Expected regtest bumper address, got: ${address}`)
  }
  // Faucet --confirm mines once; mine again so Esplora exposes block_hash + block_time for BDK.
  await fundRegtestWalletReceiveAddress(address, sats)
}
