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
  readLatestConfirmedUtxoBlockTimeMs,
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
  const addressLocator = page.locator('.design-type-addresses:not(input):not(textarea):not(select)').first()
  await expect
    .poll(
      async () => {
        const address = (await addressLocator.textContent())?.trim() ?? ''
        return address.startsWith('bcrt1') ? address : null
      },
      { timeout: 60_000, intervals: [500, 1000, 2000] },
    )
    .not.toBeNull()
  const address = (await addressLocator.textContent())?.trim() ?? ''
  if (!address.startsWith('bcrt1')) {
    throw new Error(`Expected regtest boarding address, got: ${address}`)
  }
  return address
}

/**
 * arkd `validateBoardingInput` treats block-based `boardingExitDelay` as wall-clock seconds.
 * `.env.regtest` sets `ARKD_BOARDING_EXIT_DELAY=180`, so the cooperative window is ~180s
 * from the confirmation block timestamp. The budget leaves 5s of margin and includes the round.
 */
const BOARDING_COOPERATIVE_WINDOW_MS = 180_000
const BOARDING_COOPERATIVE_SETTLE_MARGIN_MS = 5_000
const BOARDING_COOPERATIVE_SETTLE_BUDGET_MS =
  BOARDING_COOPERATIVE_WINDOW_MS - BOARDING_COOPERATIVE_SETTLE_MARGIN_MS

/**
 * Default `ARKD_SESSION_DURATION` is 30s. Do not register a round without time left to finish it.
 */
const BOARDING_OPERATOR_ROUND_RESERVE_MS = 40_000
const SETTLE_POLL_INTERVAL_MS = 500

function labeledSats(lineText: string, label: string): number {
  const match = lineText.match(new RegExp(`${label}:\\s*([\\d,]+)`))
  if (match == null) {
    return 0
  }
  return Number(match[1].replace(/,/g, ''))
}

type BoardingSettleObservation =
  | { kind: 'completed' }
  | { kind: 'in_progress' }
  | { kind: 'expired'; text: string }
  | { kind: 'error'; message: string }
  | { kind: 'ready' }
  | { kind: 'waiting' }

async function observeBoardingSettle(page: Page): Promise<BoardingSettleObservation> {
  if (
    (await page.getByText('Boarding settlement completed').isVisible()) ||
    (await page.getByText('Boarding settlement submitted to operator').isVisible())
  ) {
    return { kind: 'completed' }
  }

  const expiredLine = page.locator('li').filter({ hasText: 'Unilateral exit only:' })
  const expiredText = (await expiredLine.textContent()) ?? ''
  const expiredSats = labeledSats(expiredText, 'Unilateral exit only')
  if (expiredSats > 0) {
    return { kind: 'expired', text: expiredText.trim() }
  }

  const errorToast = page.locator('[data-sonner-toast]').filter({
    hasText: /failed|error|timed out|expired/i,
  })
  if (await errorToast.first().isVisible()) {
    const message = ((await errorToast.first().textContent()) ?? 'unknown').trim()
    return { kind: 'error', message }
  }

  const isSettling = await page.getByRole('button', { name: 'Settling…' }).isVisible()
  const isProcessingBoard = await page
    .getByText(/The Arkade server is processing your boarding/)
    .isVisible()
  const isWaitingOperator = await page.getByText('Waiting for Arkade operator').isVisible()
  const pendingIntentBanner = page.getByTestId('arkade-pending-batch-intent-banner')
  if (
    isSettling ||
    isProcessingBoard ||
    isWaitingOperator ||
    (await pendingIntentBanner.isVisible())
  ) {
    return { kind: 'in_progress' }
  }

  const readyLine = page.locator('li').filter({ hasText: 'Ready to settle:' })
  const readyText = (await readyLine.textContent()) ?? ''
  if (labeledSats(readyText, 'Ready to settle') > 0) {
    return { kind: 'ready' }
  }
  return { kind: 'waiting' }
}

/**
 * Click settle once the boarding output is ready, and keep polling until the round finishes.
 * An expired output or a settle error toast fails immediately. Those states do not recover,
 * so they must not be retried for the rest of a `toPass` timeout.
 */
export async function settleBoardingUtxo(
  page: Page,
  confirmationBlockTimeMs: number,
): Promise<void> {
  const deadlineMs = confirmationBlockTimeMs + BOARDING_COOPERATIVE_SETTLE_BUDGET_MS
  let lastSettleClickAt = 0

  while (Date.now() < deadlineMs) {
    const observation = await observeBoardingSettle(page)
    if (observation.kind === 'completed') {
      return
    }
    if (observation.kind === 'expired') {
      throw new Error(`Boarding UTXO left cooperative settle window: ${observation.text}`)
    }
    if (observation.kind === 'error') {
      throw new Error(`Boarding settle failed: ${observation.message}`)
    }
    if (observation.kind === 'in_progress') {
      await page.waitForTimeout(SETTLE_POLL_INTERVAL_MS)
      continue
    }

    const remainingMs = deadlineMs - Date.now()
    if (observation.kind === 'ready' && remainingMs < BOARDING_OPERATOR_ROUND_RESERVE_MS) {
      throw new Error(
        `Boarding UTXO is ready to settle but only ${remainingMs}ms remain before the cooperative budget ` +
          `(${confirmationBlockTimeMs} + ${BOARDING_COOPERATIVE_SETTLE_BUDGET_MS}ms). ` +
          `The operator round needs ${BOARDING_OPERATOR_ROUND_RESERVE_MS}ms.`,
      )
    }

    const settleButton = page.getByRole('button', { name: 'Settle boarding UTXO' })
    const settleClickCooldownElapsed = Date.now() - lastSettleClickAt > 2_000
    if (
      observation.kind === 'ready' &&
      settleClickCooldownElapsed &&
      (await settleButton.isEnabled())
    ) {
      await settleButton.click()
      lastSettleClickAt = Date.now()
    }
    await page.waitForTimeout(SETTLE_POLL_INTERVAL_MS)
  }

  throw new Error(
    `Boarding cooperative settle did not finish within ${BOARDING_COOPERATIVE_SETTLE_BUDGET_MS}ms of confirmation block time ${confirmationBlockTimeMs}`,
  )
}

export async function fundAndBoardToArkade(
  page: Page,
  boardSats: number,
): Promise<void> {
  const boardingAddress = await readBoardingAddress(page)
  await fundRegtestAddress(boardingAddress, boardSats)
  await waitForConfirmedBalance(boardingAddress, boardSats, 20_000)
  // Window starts at the confirmation block timestamp, not when Esplora first answers.
  // Stay on the board page so its empty-status poll can see the UTXO without a dashboard
  // scan or a reload (reload locks the wallet).
  const confirmationBlockTimeMs = await readLatestConfirmedUtxoBlockTimeMs(boardingAddress)
  await settleBoardingUtxo(page, confirmationBlockTimeMs)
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
