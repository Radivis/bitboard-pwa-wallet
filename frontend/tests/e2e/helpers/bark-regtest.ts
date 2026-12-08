import { execFile } from 'node:child_process'
import * as fs from 'node:fs/promises'
import * as path from 'node:path'
import { promisify } from 'node:util'
import { type Page, type Request, expect } from '@playwright/test'
import { satsFromFirstFormattedBitcoinDisplayInRoot } from './bitcoin-amount-display'
import { goToWalletTab } from './wallet-nav'

const execFileAsync = promisify(execFile)

const CAPTAIND_REGTEST_CONTAINER =
  process.env.CAPTAIND_REGTEST_CONTAINER ?? 'bitcoin-codex-regtest-captaind'

/** Blocks a board tx needs before captaind counts it spendable. */
export const BARK_REGTEST_BOARD_CONFIRMATIONS = 3

export const BARK_REGTEST_BOARDED_FIXTURE_DEFAULT = 'test-results/bark-boarded-fixture.json'

export function resolveBarkBoardedFixtureExportPath(): string | null {
  const raw = process.env.BARK_REGTEST_EXPORT_BOARDED_FIXTURE
  if (raw == null || raw === '' || raw === '0' || raw === 'false') return null
  if (raw === '1' || raw === 'true') return BARK_REGTEST_BOARDED_FIXTURE_DEFAULT
  return raw
}

async function runCaptaindDockerCommand(command: 'restart' | 'stop' | 'start'): Promise<void> {
  await execFileAsync('docker', [command, CAPTAIND_REGTEST_CONTAINER], {
    maxBuffer: 10 * 1024 * 1024,
  })
}

async function waitForCaptaindHealthy(): Promise<void> {
  const { waitForBarkRegtestHealthy } = await import(
    '../../../../scripts/bark-regtest-health.mjs'
  )
  await waitForBarkRegtestHealthy()
}

export async function restartCaptaind(): Promise<void> {
  await runCaptaindDockerCommand('restart')
  await waitForCaptaindHealthy()
}

/** `docker stop` returns once captaind is down, so the Ark server is unreachable afterwards. */
export async function stopCaptaind(): Promise<void> {
  await runCaptaindDockerCommand('stop')
}

export async function startCaptaind(): Promise<void> {
  await runCaptaindDockerCommand('start')
  await waitForCaptaindHealthy()
}

export async function waitForBarkLoadReady(page: Page, timeout = 120_000): Promise<void> {
  const card = page.getByTestId('dashboard-bark-balance-card')
  await expect(card).toBeVisible({ timeout })
  await expect
    .poll(
      async () => {
        const loadPhase = await card.getAttribute('data-rail-bark-load')
        if (loadPhase === 'loaded') return 'loaded'
        if (loadPhase === 'load-error') {
          const banner = page.getByTestId('bark-session-load-error-message')
          const message = ((await banner.textContent()) ?? 'unknown').trim()
          throw new Error(`Bark session failed to open: ${message}`)
        }
        return loadPhase
      },
      { timeout, intervals: [250, 500, 1000, 2000] },
    )
    .toBe('loaded')
}

export async function triggerBarkRailSync(page: Page, timeout = 120_000): Promise<void> {
  await goToWalletTab(page, 'Dashboard')
  await waitForBarkLoadReady(page, timeout)
  const syncButton = page.getByTestId('rail-sync-bark')
  await expect(syncButton).toBeEnabled({ timeout })
  await syncButton.click()
  await expect(async () => {
    const syncPhase = await page
      .getByTestId('dashboard-bark-balance-card')
      .getAttribute('data-rail-bark-sync')
    if (syncPhase !== 'not-syncing') {
      throw new Error(`Bark sync still in progress: ${syncPhase ?? 'unknown'}`)
    }
  }).toPass({ timeout })
}

/** A manual Bark sync that ends in the rail sync error, e.g. while captaind is stopped. */
export async function expectBarkRailSyncFails(page: Page, timeout = 120_000): Promise<void> {
  await goToWalletTab(page, 'Dashboard')
  await waitForBarkLoadReady(page, timeout)
  const syncButton = page.getByTestId('rail-sync-bark')
  await expect(syncButton).toBeEnabled({ timeout })
  await syncButton.click()
  await expect
    .poll(
      async () =>
        page.getByTestId('dashboard-bark-balance-card').getAttribute('data-rail-bark-sync'),
      { timeout, intervals: [500, 1000, 2000] },
    )
    .toBe('sync-error')
}

/** `null` when that rail card is not on the dashboard. */
export async function readOptionalDashboardSats(
  page: Page,
  testId: string,
): Promise<number | null> {
  const amount = page.getByTestId(testId)
  if ((await amount.count()) === 0 || !(await amount.isVisible())) return null
  return satsFromFirstFormattedBitcoinDisplayInRoot(amount)
}

export async function readDashboardOnchainSats(page: Page): Promise<number> {
  const amount = page.getByTestId('dashboard-onchain-balance-amount')
  await expect(amount).toBeVisible()
  return satsFromFirstFormattedBitcoinDisplayInRoot(amount)
}

/** Spendable line when some sats are locked; otherwise the card total is the spendable amount. */
export async function readDashboardBarkSpendableSats(page: Page): Promise<number> {
  const spendable = page.getByTestId('dashboard-bark-balance-spendable')
  if ((await spendable.count()) > 0 && (await spendable.isVisible())) {
    return satsFromFirstFormattedBitcoinDisplayInRoot(spendable)
  }
  return satsFromFirstFormattedBitcoinDisplayInRoot(
    page.getByTestId('dashboard-bark-balance-amount'),
  )
}

export async function exportBoardedBarkFixture(page: Page, password: string): Promise<{
  mnemonic: string
  recordEnvelope: string
}> {
  await page.waitForFunction(
    () => typeof window.__e2eExportBoardedBarkFixture === 'function',
    undefined,
    { timeout: 15_000 },
  )
  return page.evaluate(async (fixturePassword) => {
    const exportFn = window.__e2eExportBoardedBarkFixture
    if (exportFn == null) {
      throw new Error(
        '__e2eExportBoardedBarkFixture not available (DEV + VITE_E2E_BARK_REGTEST required)',
      )
    }
    return exportFn(fixturePassword)
  }, password)
}

const BARK_REGTEST_SERVER_PORT = '3535'

/** Local captaind, a Bark gRPC-Web path, or the same-origin handshake notice. */
export function isBarkServerContactUrl(rawUrl: string): boolean {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    return false
  }
  const host = url.hostname
  const isLocalCaptaind =
    (host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1') &&
    url.port === BARK_REGTEST_SERVER_PORT
  if (isLocalCaptaind) return true
  return url.pathname.includes('/bark_server.') || url.pathname.startsWith('/api/bark/server-notice')
}

/**
 * Runs `action` and fails when the page or its worker contacts the Bark server.
 * A thrown action error is kept when no contact was recorded.
 */
export async function expectNoBarkServerContactDuring(
  page: Page,
  action: () => Promise<void>,
): Promise<void> {
  const contacted: string[] = []
  const seen = new Set<string>()
  const onRequest = (request: Request) => {
    const url = request.url()
    if (!isBarkServerContactUrl(url)) return
    const line = `${request.method()} ${url}`
    if (seen.has(line)) return
    seen.add(line)
    contacted.push(line)
  }
  const browserContext = page.context()
  page.on('request', onRequest)
  browserContext.on('request', onRequest)
  let actionError: unknown
  try {
    await action()
  } catch (err) {
    actionError = err
  } finally {
    page.off('request', onRequest)
    browserContext.off('request', onRequest)
  }
  if (contacted.length > 0) {
    const contactError = new Error(
      `Emergency exit contacted the Bark server:\n${contacted.join('\n')}`,
    )
    if (actionError instanceof Error) contactError.cause = actionError
    throw contactError
  }
  if (actionError) throw actionError
}

export async function writeBoardedBarkFixture(
  page: Page,
  fixturePath: string,
  password: string,
): Promise<void> {
  const fixture = await exportBoardedBarkFixture(page, password)
  if (fixture.mnemonic.trim() === '' || fixture.recordEnvelope.trim() === '') {
    throw new Error('Bark boarded fixture is missing a mnemonic or record envelope')
  }
  await fs.mkdir(path.dirname(fixturePath), { recursive: true })
  await fs.writeFile(fixturePath, JSON.stringify(fixture, null, 2), 'utf8')
}
