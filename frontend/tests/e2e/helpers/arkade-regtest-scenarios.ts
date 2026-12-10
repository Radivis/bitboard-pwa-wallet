import { type Page, expect } from '@playwright/test'
import * as fs from 'node:fs/promises'
import * as path from 'node:path'
import { restartArkadeOperator, rotateRegtestSigner } from './regtest'
import {
  ARKADE_REGTEST_BOARDED_FIXTURE_DEFAULT,
  ARKADE_REGTEST_COMMITMENT_CONFIRM_BLOCKS,
  ARKADE_REGTEST_RECOVERABLE_MINE_BLOCKS,
  ARKADE_REGTEST_RENEWAL_SOON_MINE_BLOCKS,
  mineRegtestBlocks,
} from './arkade-regtest'
import {
  fundAndBoardToArkade,
  goToArkadeManagementPanel,
  setupRegtestArkadeWallet,
} from './arkade-management'
import {
  clickArkadeGenerateNewAddress,
  goToReceiveArkadeMode,
  readDashboardArkadeOffchainSpendableSats,
  readReceiveArkadeAddress,
  sendArkadeOffchainPayment,
  triggerArkadeRailSync,
  waitForArkadeLoadReady,
  exportBoardedWalletSdkPersistenceJson,
} from './dashboard-arkade'
import { goToWalletTab } from './wallet-nav'
import { unlockWalletViaUI } from './wallet-setup'
import { generateMnemonic } from '@scure/bip39'
import { wordlist as englishWordlist } from '@scure/bip39/wordlists/english.js'

export const DEFAULT_BOARD_SATS = 200_000

/** Self-send fraction used to split a boarded VTXO into two preconfirmed outputs (REG-07). */
export const PRECONFIRMED_SELF_SEND_FRACTION = 0.4

/**
 * Second-hop self-send fraction (30% of boarded amount) — below the first-hop 40% payment size so
 * coin selection must spend the larger change vtxo from the first split, leaving a sibling vtxo on
 * the upstream ark host while a downstream ark leaf is created.
 */
export const PRECONFIRMED_CHAINED_SELF_SEND_FRACTION = 0.3

function resolveBoardedFixtureExportPath(): string | undefined {
  const raw = process.env.ARKADE_REGTEST_EXPORT_BOARDED_FIXTURE
  if (raw == null || raw === '') {
    return undefined
  }
  if (raw === '1' || raw === 'true') {
    return path.resolve(process.cwd(), ARKADE_REGTEST_BOARDED_FIXTURE_DEFAULT)
  }
  return path.isAbsolute(raw) ? raw : path.resolve(process.cwd(), raw)
}

/**
 * Each serial @arkade-regtest test gets its OWN freshly generated wallet so VTXOs, boarding outputs
 * and cumulative block mining from earlier tests cannot bleed into later ones. Combined with the
 * per-test arkd restart, this gives every test the clean state in which it passes in isolation.
 */
function freshRegtestWalletMnemonic(): string {
  return generateMnemonic(englishWordlist, 128)
}

const RECOVERABLE_BANNER_POLL_TIMEOUT_MS = 300_000

async function waitForRecoverableVtxoBanner(page: Page): Promise<void> {
  await expect(async () => {
    await goToWalletTab(page, 'Dashboard')
    await triggerArkadeRailSync(page, 120_000)
    await goToArkadeManagementPanel(page)
    await expect(page.getByTestId('arkade-recoverable-vtxo-banner')).toBeVisible({
      timeout: 10_000,
    })
  }).toPass({ timeout: RECOVERABLE_BANNER_POLL_TIMEOUT_MS })
}

export async function prepareFundedArkadeBalance(
  page: Page,
  boardSats: number = DEFAULT_BOARD_SATS,
): Promise<void> {
  await setupRegtestArkadeWallet(page, freshRegtestWalletMnemonic())
  await fundAndBoardToArkade(page, boardSats)
}

/** Funded boarded wallet on Management with accepted operator config (no trust pending). */
export async function prepareOperatorTrustBaseline(
  page: Page,
  boardSats: number = DEFAULT_BOARD_SATS,
): Promise<void> {
  await prepareFundedArkadeBalance(page, boardSats)
  await goToArkadeManagementPanel(page)
}

export async function prepareRecoverableVtxoScenario(page: Page): Promise<void> {
  await prepareFundedArkadeBalance(page)
  await mineRegtestBlocks(ARKADE_REGTEST_RECOVERABLE_MINE_BLOCKS)
  await waitForRecoverableVtxoBanner(page)
}

export async function prepareVtxoRenewalScenario(page: Page): Promise<void> {
  await prepareFundedArkadeBalance(page)
  await mineRegtestBlocks(ARKADE_REGTEST_RENEWAL_SOON_MINE_BLOCKS)
  await goToWalletTab(page, 'Dashboard')
  await triggerArkadeRailSync(page)
  await goToArkadeManagementPanel(page)
}

/**
 * Confirm the settlement round's commitment tx so the freshly settled VTXO becomes
 * confirmed/spendable (and thus an exit candidate). Mines only a single block — far below the VTXO
 * tree expiry — so the VTXO stays live, unlike the recoverable scenario which mines past expiry.
 */
async function confirmSettledVtxoAndSync(page: Page): Promise<void> {
  await mineRegtestBlocks(ARKADE_REGTEST_COMMITMENT_CONFIRM_BLOCKS)
  await goToWalletTab(page, 'Dashboard')
  await triggerArkadeRailSync(page)
}

export async function prepareCollaborativeExitScenario(page: Page): Promise<void> {
  await prepareFundedArkadeBalance(page)
  await confirmSettledVtxoAndSync(page)
  await expect(
    page
      .getByTestId('dashboard-arkade-balance-card')
      .getByRole('link', { name: 'Offboard' }),
  ).toBeVisible()
}

export async function prepareUnilateralUnrollScenario(page: Page): Promise<void> {
  // Unilateral unroll needs a LIVE, confirmed VTXO. The previous
  // `mineRegtestBlocks(RECOVERABLE_MINE_BLOCKS)` call here mined past the VTXO tree expiry, so the
  // operator swept the VTXO before the test could unroll it and arkd rejected it as "not eligible".
  // We instead mine just enough to confirm the settlement commitment (so the VTXO is exit-eligible)
  // while staying well under expiry.
  await prepareFundedArkadeBalance(page)
  await confirmSettledVtxoAndSync(page)
  await goToArkadeManagementPanel(page)
}

/**
 * Self-send a fraction of the boarded balance to the wallet's own Arkade receive address,
 * splitting one preconfirmed VTXO into two without mining the settlement commitment.
 */
export async function splitBoardedVtxoViaArkadeSelfSend(
  page: Page,
  boardSats: number = DEFAULT_BOARD_SATS,
): Promise<void> {
  const selfSendSats = Math.floor(boardSats * PRECONFIRMED_SELF_SEND_FRACTION)
  await goToReceiveArkadeMode(page)
  const receiveAddress = await readReceiveArkadeAddress(page)
  await sendArkadeOffchainPayment(page, {
    recipientAddress: receiveAddress,
    amountSats: selfSendSats,
    timeout: 120_000,
  })
  await goToWalletTab(page, 'Dashboard')
  await triggerArkadeRailSync(page, 120_000)
}

/**
 * Self-send to a freshly generated Arkade receive address (second hop in REG-07 chain scenario).
 */
export async function selfSendToNewArkadeReceiveAddress(
  page: Page,
  amountSats: number,
): Promise<void> {
  await goToReceiveArkadeMode(page)
  const previousAddress = await readReceiveArkadeAddress(page)
  await clickArkadeGenerateNewAddress(page)
  await expect(page.getByText('New Arkade address generated')).toBeVisible({ timeout: 60_000 })

  let newAddress = previousAddress
  await expect(async () => {
    newAddress = await readReceiveArkadeAddress(page)
    if (newAddress === previousAddress) {
      throw new Error('Arkade receive address did not advance after Generate New Address')
    }
  }).toPass({ timeout: 60_000 })

  await sendArkadeOffchainPayment(page, {
    recipientAddress: newAddress,
    amountSats,
    timeout: 120_000,
  })
  await goToWalletTab(page, 'Dashboard')
  await triggerArkadeRailSync(page, 120_000)
}

/**
 * Boarded wallet with one preconfirmed VTXO (REG-07b automatic unroll happy path).
 */
export async function prepareSinglePreconfirmedUnilateralExitScenario(page: Page): Promise<void> {
  await prepareFundedArkadeBalance(page)
  await goToArkadeManagementPanel(page)
}

/**
 * Boarded wallet with two preconfirmed VTXOs after a single 40% self-send (topology / sibling coverage).
 */
export async function prepareSimplePreconfirmedUnilateralExitScenario(page: Page): Promise<void> {
  await prepareFundedArkadeBalance(page)
  await splitBoardedVtxoViaArkadeSelfSend(page)
  await goToArkadeManagementPanel(page)
}

/**
 * Boarded wallet with preconfirmed VTXOs after two chained self-sends (REG-07 topology branch).
 * 1) 40% self-send splits the boarded balance; 2) 30% self-send to a new receive address creates
 * an intermediate ark host with exitable outpoints that must not be leaf-selectable.
 */
export async function prepareChainedPreconfirmedUnilateralExitScenario(page: Page): Promise<void> {
  await prepareFundedArkadeBalance(page)
  await splitBoardedVtxoViaArkadeSelfSend(page)
  const secondSelfSendSats = Math.floor(DEFAULT_BOARD_SATS * PRECONFIRMED_CHAINED_SELF_SEND_FRACTION)
  await selfSendToNewArkadeReceiveAddress(page, secondSelfSendSats)
  await goToArkadeManagementPanel(page)
}

/** @deprecated Use prepareSimplePreconfirmedUnilateralExitScenario or prepareChainedPreconfirmedUnilateralExitScenario */
export async function preparePreconfirmedUnilateralExitScenario(page: Page): Promise<void> {
  await prepareChainedPreconfirmedUnilateralExitScenario(page)
}

/** Assert the VTXO viewer shows at least `minimumCount` preconfirmed VTXOs; returns the actual count. */
export async function assertPreconfirmedVtxoCountAtLeast(
  page: Page,
  minimumCount = 2,
): Promise<number> {
  await goToArkadeManagementPanel(page)
  await page.getByRole('link', { name: 'View VTXOs' }).click()
  await expect(page.getByRole('heading', { name: /VTXOs/i })).toBeVisible({ timeout: 60_000 })
  await expect(page.getByText('Loading VTXOs…')).not.toBeVisible({ timeout: 60_000 })

  let actualCount = 0
  await expect(async () => {
    const preconfirmedFilter = page.getByRole('button', { name: /^Pre-confirmed \(\d+\)$/ })
    await expect(preconfirmedFilter).toBeVisible({ timeout: 5_000 })
    const filterLabel = (await preconfirmedFilter.textContent())?.trim() ?? ''
    const match = filterLabel.match(/^Pre-confirmed \((\d+)\)$/)
    if (match == null) {
      throw new Error(`Unexpected preconfirmed filter label: "${filterLabel}"`)
    }
    actualCount = Number(match[1])
    if (actualCount < minimumCount) {
      throw new Error(`Expected at least ${minimumCount} preconfirmed VTXOs, saw ${actualCount}`)
    }
  }).toPass({ timeout: 60_000 })

  const preconfirmedFilter = page.getByRole('button', {
    name: new RegExp(`^Pre-confirmed \\(${actualCount}\\)$`),
  })
  await preconfirmedFilter.click()
  await expect(page.locator('[data-testid^="arkade-vtxo-card-"]')).toHaveCount(actualCount, {
    timeout: 60_000,
  })
  return actualCount
}

/** Assert the VTXO viewer shows the expected number of preconfirmed VTXOs. */
export async function assertPreconfirmedVtxoVisibleOnViewer(
  page: Page,
  expectedCount = 2,
): Promise<void> {
  await goToArkadeManagementPanel(page)
  await page.getByRole('link', { name: 'View VTXOs' }).click()
  await expect(page.getByRole('heading', { name: /VTXOs/i })).toBeVisible({ timeout: 60_000 })

  const preconfirmedFilter = page.getByRole('button', {
    name: new RegExp(`^Pre-confirmed \\(${expectedCount}\\)$`),
  })
  await expect(preconfirmedFilter).toBeVisible({ timeout: 60_000 })
  await preconfirmedFilter.click()
  await expect(page.locator('[data-testid^="arkade-vtxo-card-"]')).toHaveCount(expectedCount, {
    timeout: 60_000,
  })
}

/**
 * Fund and board on the pre-rotation signer, rotate the operator with a future cooperative cutoff,
 * restart arkd, and reload so the wallet reopens with a signer migration hint.
 *
 * When `ARKADE_REGTEST_EXPORT_BOARDED_FIXTURE` is set, writes `{ mnemonic, persistence_before_rotate }`
 * JSON for `bitcoin-codex-arkade` `cooperative_signer_migration_clears_pending_recovery_due_to_expired_signer_with_boarded_fixture`.
 */
export async function prepareSignerMigrationScenario(page: Page): Promise<number> {
  const boardSats = DEFAULT_BOARD_SATS
  const mnemonic = freshRegtestWalletMnemonic()
  await setupRegtestArkadeWallet(page, mnemonic)
  await fundAndBoardToArkade(page, boardSats)
  // Headline spendable still includes the boarding output until Esplora shows it spent.
  // That double count (VTXO + boarding) is not what migration preserves.
  const balanceBeforeRotate = await readDashboardArkadeOffchainSpendableSats(page)

  const fixtureExportPath = resolveBoardedFixtureExportPath()
  if (fixtureExportPath) {
    await triggerArkadeRailSync(page, 120_000)
    const persistenceBeforeRotate = await exportBoardedWalletSdkPersistenceJson(page)
    await fs.mkdir(path.dirname(fixtureExportPath), { recursive: true })
    await fs.writeFile(
      fixtureExportPath,
      JSON.stringify({ mnemonic, persistence_before_rotate: persistenceBeforeRotate }, null, 2),
      'utf8',
    )
    console.info(`wrote boarded wallet fixture for Rust regtest to ${fixtureExportPath}`)
  }

  await rotateRegtestSigner()
  await restartArkadeOperator()
  await page.reload()
  await page.goto('/wallet')
  await unlockWalletViaUI(page)
  await waitForArkadeLoadReady(page, 120_000)
  await expect(page.getByTestId('arkade-signer-migration-banner')).toBeVisible({
    timeout: 60_000,
  })
  await acceptRotatedSignerBeforeCooperativeMigration(page)
  return balanceBeforeRotate
}

/**
 * Rotating the operator signer changes the config digest. The review modal then
 * enters autonomous mode, which disables Migrate funds until the new signer is accepted.
 */
async function acceptRotatedSignerBeforeCooperativeMigration(page: Page): Promise<void> {
  const reviewDialog = page.getByRole('dialog', { name: 'Operator configuration changed' })
  const migrateButton = page.getByRole('button', { name: /Migrate funds/i })

  await expect(async () => {
    if (await reviewDialog.isVisible()) return
    if (await migrateButton.isEnabled()) return
    throw new Error('waiting for the operator review dialog or an enabled Migrate funds button')
  }).toPass({ timeout: 60_000 })

  if (!(await reviewDialog.isVisible())) return

  const reviewChanges = reviewDialog.getByRole('button', { name: 'Review changes' })
  await expect(reviewChanges).toBeEnabled({ timeout: 90_000 })
  await reviewChanges.click()
  await expect(page).toHaveURL(/\/wallet\/arkade\/operator-info$/, { timeout: 30_000 })
  await page
    .getByRole('button', { name: 'Trust Arkade operator and accept changes' })
    .first()
    .click()

  await goToWalletTab(page, 'Dashboard')
  await expect(reviewDialog).toHaveCount(0)
  await expect(page.getByTestId('arkade-signer-migration-banner')).toBeVisible({
    timeout: 60_000,
  })
  await expect(migrateButton).toBeEnabled({ timeout: 60_000 })
}
