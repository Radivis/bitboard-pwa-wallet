/**
 * Arkade operator trust (digest mismatch) against live arkd (arkade-regtest).
 *
 * Run: `npm run test:e2e:arkade-regtest-operator-trust` from `frontend/`.
 *
 * Contract: E2E-ARK-REG-06 — see doc/features/arkade-regtest-contract.yaml
 */
import { test, expect, type Page } from '@playwright/test'
import { prepareOperatorTrustBaseline } from './helpers/arkade-regtest-scenarios'
import {
  applyRegtestOperatorConfigTrustMismatch,
  ensureRegtestOperatorTrustBaseline,
  OPERATOR_TRUST_REGTEST_BASELINE,
  OPERATOR_TRUST_REGTEST_MISMATCH,
} from './helpers/regtest'
import {
  triggerArkadeRailSync,
  waitForArkadeLoadReady,
} from './helpers/dashboard-arkade'
import { goToWalletTab } from './helpers/wallet-nav'
import { TEST_PASSWORD } from './helpers/wallet-setup'
import { goToArkadeManagementPanel } from './helpers/arkade-management'
import { designOnOffButton } from './helpers/design-on-off-switch'

const ARKADE_OPERATOR_TRUST_REGTEST_TIMEOUT_MS = 600_000

async function readOperatorTrustStatusForE2e(page: Page) {
  return page.evaluate(async () => {
    const readStatus = window.__e2eGetOperatorTrustStatus
    if (readStatus == null) {
      throw new Error('__e2eGetOperatorTrustStatus unavailable (DEV + VITE_E2E_ARKADE_REGTEST required)')
    }
    return readStatus()
  })
}

async function expectArkadeOperatorSyncSucceeded(page: Page): Promise<void> {
  await expect(page.getByTestId('wallet-sync-error-banner-arkade')).not.toBeVisible({
    timeout: 5_000,
  })
}

function autonomousModeOnButton(page: Page) {
  return designOnOffButton(
    page.getByTestId('arkade-autonomous-mode-switch').getByRole('group', { name: 'Autonomous mode' }),
    'On',
  )
}

function operatorInfoTable(page: Page, testId: string) {
  return page.getByTestId(testId)
}

async function expectOperatorInfoField(
  page: Page,
  testId: string,
  fieldLabel: string,
  value: string,
): Promise<void> {
  const row = operatorInfoTable(page, testId).locator('tr').filter({ hasText: fieldLabel })
  await expect(row).toBeVisible()
  await expect(row.getByRole('cell', { name: value })).toBeVisible()
}

test.describe('Arkade operator trust regtest @arkade-operator-trust-regtest', () => {
  test.describe.configure({ mode: 'serial', timeout: ARKADE_OPERATOR_TRUST_REGTEST_TIMEOUT_MS })

  test.beforeEach(async () => {
    test.skip(
      process.env.VITE_E2E_ARKADE_REGTEST !== 'true',
      'Run with VITE_E2E_ARKADE_REGTEST=true (npm run test:e2e:arkade-regtest-operator-trust).',
    )
    await ensureRegtestOperatorTrustBaseline()
  })

  test('E2E-ARK-REG-06 operator trust review in autonomous mode then accept', async ({
    page,
  }) => {
    await prepareOperatorTrustBaseline(page)

    const baselineInfoResponse = await fetch('http://localhost:7070/v1/info')
    const baselineInfo = (await baselineInfoResponse.json()) as {
      digest: string
      sessionDuration: string
      unilateralExitDelay: string
      boardingExitDelay: string
    }
    const trustBeforeApply = await readOperatorTrustStatusForE2e(page)
    expect(trustBeforeApply.acceptedDigest).toBe(baselineInfo.digest)
    expect(baselineInfo.sessionDuration).toBe(
      String(OPERATOR_TRUST_REGTEST_BASELINE.sessionDuration),
    )
    expect(baselineInfo.unilateralExitDelay).toBe(
      String(OPERATOR_TRUST_REGTEST_BASELINE.unilateralExitDelay),
    )
    expect(baselineInfo.boardingExitDelay).toBe(
      String(OPERATOR_TRUST_REGTEST_BASELINE.boardingExitDelay),
    )

    await expect(page.getByRole('heading', { name: 'Incoming operator info' })).not.toBeVisible()

    await applyRegtestOperatorConfigTrustMismatch()

    const mismatchInfoResponse = await fetch('http://localhost:7070/v1/info')
    const mismatchInfo = (await mismatchInfoResponse.json()) as { digest: string }
    expect(mismatchInfo.digest).not.toBe(baselineInfo.digest)

    await goToWalletTab(page, 'Dashboard')
    await triggerArkadeRailSync(page, 120_000)
    await expectArkadeOperatorSyncSucceeded(page)

    await expect(async () => {
      const trustStatusAfterSync = await readOperatorTrustStatusForE2e(page)
      expect(
        trustStatusAfterSync.operatorTrustPending,
        `operator trust not pending after sync (live digest ${mismatchInfo.digest}): ${JSON.stringify(trustStatusAfterSync)}`,
      ).toBe(true)
    }).toPass({ timeout: 30_000 })

    const reviewModal = page.getByRole('dialog', { name: 'Operator configuration changed' })
    await expect(reviewModal).toBeVisible({ timeout: 90_000 })
    await expect(async () => {
      const trustStatusWhileReviewing = await readOperatorTrustStatusForE2e(page)
      expect(
        trustStatusWhileReviewing.reviewingInAutonomous,
        `review stays disabled until autonomous mode is on: ${JSON.stringify(trustStatusWhileReviewing)}`,
      ).toBe(true)
    }).toPass({ timeout: 90_000 })
    await expect(
      reviewModal.getByText(
        'The Arkade operator changed its rules. Review of those changes is pending.',
      ),
    ).toBeVisible()
    await expect(
      reviewModal.getByText('Arkade requires the Arkade operator for co-signing transactions.'),
    ).toBeVisible()
    await expect(
      reviewModal.getByText(
        "Without the operator's collaboration, unilateral exit is still possible, but it is costly in transaction fees.",
      ),
    ).toBeVisible()
    await expect(
      reviewModal.getByText('Bitcoin Codex has switched to autonomous mode as a safety measure.'),
    ).toBeVisible()
    await expect(
      reviewModal.getByText(
        'In autonomous mode there is no communication between Bitcoin Codex and the Arkade operator, so sync and Arkade transactions are disabled.',
      ),
    ).toBeVisible()
    await expect(
      reviewModal.getByText(
        'Autonomous mode remains active until the new operator changes are accepted.',
      ),
    ).toBeVisible()
    await reviewModal.getByRole('button', { name: 'Review changes' }).click()

    await expect(page).toHaveURL(/\/wallet\/arkade\/operator-info$/, { timeout: 30_000 })
    await expect(reviewModal).not.toBeVisible()
    await expect(page.getByRole('heading', { name: 'Operator info', exact: true })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Operator info differences' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Incoming operator info' })).toBeVisible()
    const differencesHeading = page.getByRole('heading', { name: 'Operator info differences' })
    const incomingHeading = page.getByRole('heading', { name: 'Incoming operator info' })
    const previousHeading = page.getByRole('heading', { name: 'Previous operator info' })
    await expect(previousHeading).toBeVisible()
    const incomingBox = await incomingHeading.boundingBox()
    const previousBox = await previousHeading.boundingBox()
    const differencesBox = await differencesHeading.boundingBox()
    expect(incomingBox).not.toBeNull()
    expect(previousBox).not.toBeNull()
    expect(differencesBox).not.toBeNull()
    expect(differencesBox!.y).toBeLessThan(incomingBox!.y)
    expect(incomingBox!.y).toBeLessThan(previousBox!.y)

    const sessionDurationDifference = page.getByTestId(
      'arkade-operator-info-difference-session_duration',
    )
    await expect(sessionDurationDifference).toBeVisible()
    await expect(sessionDurationDifference).toContainText(
      String(OPERATOR_TRUST_REGTEST_BASELINE.sessionDuration),
    )
    await expect(sessionDurationDifference).toContainText(
      String(OPERATOR_TRUST_REGTEST_MISMATCH.sessionDuration),
    )

    await expectOperatorInfoField(
      page,
      'arkade-operator-info-previous',
      'Session duration (seconds)',
      String(OPERATOR_TRUST_REGTEST_BASELINE.sessionDuration),
    )
    await expectOperatorInfoField(
      page,
      'arkade-operator-info-incoming',
      'Session duration (seconds)',
      String(OPERATOR_TRUST_REGTEST_MISMATCH.sessionDuration),
    )
    await expectOperatorInfoField(
      page,
      'arkade-operator-info-previous',
      'Unilateral exit delay (blocks)',
      String(OPERATOR_TRUST_REGTEST_BASELINE.unilateralExitDelay),
    )
    await expectOperatorInfoField(
      page,
      'arkade-operator-info-incoming',
      'Unilateral exit delay (blocks)',
      String(OPERATOR_TRUST_REGTEST_MISMATCH.unilateralExitDelay),
    )
    await expectOperatorInfoField(
      page,
      'arkade-operator-info-previous',
      'Boarding exit delay (blocks)',
      String(OPERATOR_TRUST_REGTEST_BASELINE.boardingExitDelay),
    )
    await expectOperatorInfoField(
      page,
      'arkade-operator-info-incoming',
      'Boarding exit delay (blocks)',
      String(OPERATOR_TRUST_REGTEST_MISMATCH.boardingExitDelay),
    )
    await expect(
      operatorInfoTable(page, 'arkade-operator-info-incoming')
        .locator('tr')
        .filter({ hasText: 'Session duration (seconds)' })
        .getByText('Changed'),
    ).toBeVisible()

    await expect(
      page.getByRole('button', { name: 'Review changes safely in autonomous mode' }),
    ).toHaveCount(0)
    await expect(
      page.getByRole('button', { name: 'Trust Arkade operator and accept changes' }),
    ).toHaveCount(2)

    await goToArkadeManagementPanel(page)
    await expect(page.getByTestId('arkade-operator-trust-review-banner')).toBeVisible({
      timeout: 30_000,
    })
    await expect(
      page.getByRole('button', { name: 'Trust Arkade operator and accept changes' }),
    ).not.toBeVisible()
    await expect(autonomousModeOnButton(page)).toHaveAttribute('aria-pressed', 'true', {
      timeout: 30_000,
    })

    await page.getByRole('button', { name: 'Lock Wallet' }).click()
    await expect(page.getByRole('region', { name: 'Wallet lock privacy notice' })).toBeVisible({
      timeout: 30_000,
    })
    await page.getByRole('button', { name: 'Unlock wallet and go to previous page' }).click()
    await expect(page.getByRole('heading', { name: 'Unlock Wallet' })).toBeVisible({
      timeout: 15_000,
    })
    await page.getByLabel('Bitcoin Codex app password').fill(TEST_PASSWORD)
    await page.getByRole('button', { name: 'Unlock' }).click()
    await expect(page.getByRole('button', { name: 'Lock Wallet' })).toBeVisible({
      timeout: 90_000,
    })
    await goToWalletTab(page, 'Dashboard')
    await waitForArkadeLoadReady(page, 120_000)
    await goToArkadeManagementPanel(page)

    await expect(page).not.toHaveURL(/\/wallet\/arkade\/operator-info$/)
    await expect(page.getByRole('dialog', { name: 'Operator configuration changed' })).toHaveCount(0)
    await expect(page.getByTestId('arkade-operator-trust-review-banner')).toBeVisible({
      timeout: 30_000,
    })
    await expect(autonomousModeOnButton(page)).toHaveAttribute('aria-pressed', 'true', {
      timeout: 30_000,
    })

    await page
      .getByTestId('arkade-operator-trust-review-banner')
      .getByRole('link', { name: 'Review operator info' })
      .click()
    await expect(page).toHaveURL(/\/wallet\/arkade\/operator-info$/, { timeout: 30_000 })
    await page
      .getByRole('button', { name: 'Trust Arkade operator and accept changes' })
      .first()
      .click()

    await goToArkadeManagementPanel(page)
    await expect(page.getByTestId('arkade-operator-trust-review-banner')).not.toBeVisible({
      timeout: 120_000,
    })
    await expect(page.getByTestId('arkade-operator-trust-pending-banner')).not.toBeVisible()
    await expect(autonomousModeOnButton(page)).toHaveAttribute('aria-pressed', 'false', {
      timeout: 30_000,
    })
    await expect(page.getByRole('heading', { name: 'Incoming operator info' })).not.toBeVisible()

    const trustStatusAfterAccept = await readOperatorTrustStatusForE2e(page)
    expect(trustStatusAfterAccept.operatorTrustPending).toBe(false)
    expect(trustStatusAfterAccept.pendingDigest).toBeUndefined()
    expect(trustStatusAfterAccept.acceptedDigest).toBe(mismatchInfo.digest)
  })
})
