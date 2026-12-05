import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { expect, test, type Page } from '@playwright/test'

const frontendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

type CspViolation = {
  effectiveDirective: string
  blockedURI: string
}

function walletContentSecurityPolicy(): string {
  const vercelConfig = JSON.parse(
    fs.readFileSync(path.join(frontendRoot, 'vercel.json'), 'utf8'),
  ) as {
    headers?: { headers?: { key: string; value: string }[] }[]
  }
  for (const rule of vercelConfig.headers ?? []) {
    const policy = rule.headers?.find((header) => header.key === 'Content-Security-Policy')
    if (policy != null) return policy.value
  }
  throw new Error('frontend/vercel.json is missing Content-Security-Policy')
}

async function installViolationRecorder(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const target = window as Window & { __cspViolations?: CspViolation[] }
    target.__cspViolations = []
    document.addEventListener('securitypolicyviolation', (event) => {
      target.__cspViolations?.push({
        effectiveDirective: event.effectiveDirective,
        blockedURI: event.blockedURI,
      })
    })
  })
}

async function recordedViolations(page: Page): Promise<CspViolation[]> {
  return page.evaluate(
    () =>
      (window as Window & { __cspViolations?: CspViolation[] }).__cspViolations ?? [],
  )
}

test.describe('content security policy', () => {
  test('dev server reports the vercel policy and allows same-origin images', async ({ page }) => {
    await installViolationRecorder(page)

    const shell = await page.goto('/')
    expect(shell?.headers()['content-security-policy-report-only']).toBe(
      walletContentSecurityPolicy(),
    )
    const shellViolations = await recordedViolations(page)

    await page.goto('/guides/how-to-get-bitcoin/exchanges/1')
    const guideImage = page.getByRole('img', { name: 'Comparing crypto exchanges on a laptop' })
    await expect(guideImage).toBeVisible()
    // The report for an image is raised when its request starts, so it exists once the image has loaded.
    await expect
      .poll(() =>
        guideImage.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0),
      )
      .toBe(true)
    const guideViolations = await recordedViolations(page)

    const imageViolations = [...shellViolations, ...guideViolations].filter((violation) =>
      violation.effectiveDirective.startsWith('img-src'),
    )
    expect(imageViolations).toEqual([])
  })
})
