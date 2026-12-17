import { test, expect } from '@playwright/test'

test.describe('Move to bitcoin-codex.com guide', () => {
  test('centers the Guides button label with space after the icon', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/guides')

    const moveGuideLink = page.getByRole('link', { name: /Move to\s+bitcoin-codex\.com/ })
    await expect(moveGuideLink).toBeVisible()

    const layout = await moveGuideLink.evaluate((link) => {
      const label = link.querySelector('span')
      const icon = link.querySelector('svg')
      if (!label || !icon) return null
      const linkBox = link.getBoundingClientRect()
      const labelBox = label.getBoundingClientRect()
      const iconBox = icon.getBoundingClientRect()
      const contentLeft = Math.min(iconBox.left, labelBox.left)
      const contentRight = Math.max(iconBox.right, labelBox.right)
      const contentMidpoint = (contentLeft + contentRight) / 2
      const linkMidpoint = linkBox.left + linkBox.width / 2
      return {
        columnGap: getComputedStyle(link).columnGap,
        textAlign: getComputedStyle(label).textAlign,
        midpointDelta: Math.abs(contentMidpoint - linkMidpoint),
        iconToLabelGap: labelBox.left - iconBox.right,
      }
    })

    expect(layout).not.toBeNull()
    expect(layout?.columnGap).toBe('8px')
    expect(layout?.textAlign).toBe('center')
    expect(layout?.iconToLabelGap).toBeGreaterThanOrEqual(8)
    expect(layout?.midpointDelta).toBeLessThan(2)
  })

  test('walks the four steps and does not show a comic', async ({ page }) => {
    await page.goto('/guides/move-to-bitcoin-codex-com')
    await expect(page).toHaveURL(/\/guides\/move-to-bitcoin-codex-com\/1$/)

    await page.goto('/guides/move-to-bitcoin-codex-com/nope')
    await expect(page).toHaveURL(/\/guides\/move-to-bitcoin-codex-com\/1$/)

    await expect(page.getByRole('heading', { name: 'Move to bitcoin-codex.com' })).toBeVisible()
    await expect(page.getByText('Step 1/4')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Why this move is necessary' })).toBeVisible()
    await expect(page.getByRole('img')).toHaveCount(0)

    const stepNav = page.locator('#guide-step-nav')
    await expect(stepNav).toBeVisible()
    await expect(page.getByRole('link', { name: 'Next step' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Previous step' })).toHaveCount(0)

    await page.getByRole('link', { name: 'Last step' }).click()
    await expect(page).toHaveURL(/\/guides\/move-to-bitcoin-codex-com\/4$/)
    await expect(page.getByText('Step 4/4')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Use the new address' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Next step' })).toHaveCount(0)
    await expect(page.getByRole('img')).toHaveCount(0)

    await page.getByRole('link', { name: 'First step' }).click()
    await expect(page).toHaveURL(/\/guides\/move-to-bitcoin-codex-com\/1$/)
    await expect(page.getByText('Step 1/4')).toBeVisible()

    await page.getByRole('link', { name: 'Next step' }).click()
    await expect(page).toHaveURL(/\/guides\/move-to-bitcoin-codex-com\/2$/)
    await expect(page.getByText('Step 2/4')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Export the wallet' })).toBeVisible()
  })
})
