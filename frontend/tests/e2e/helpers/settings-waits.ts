import { type Locator, type Page, expect } from '@playwright/test'

/** Settings subsection bar (Main / Security / Features / About). */
export async function openSettingsMainTab(page: Page): Promise<void> {
  await page
    .getByRole('navigation', { name: 'Settings' })
    .getByRole('link', { name: 'Main' })
    .click()
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
}

export async function openSettingsFeaturesTab(page: Page): Promise<void> {
  await page
    .getByRole('navigation', { name: 'Settings' })
    .getByRole('link', { name: 'Features' })
    .click()
  await expect(page.getByRole('heading', { name: 'Features' })).toBeVisible()
}

/** Networks that are only disabled during an in-flight switch (not feature-gated). */
const SETTINGS_NETWORK_SWITCH_IDLE_BUTTONS = ['Testnet', 'Signet', 'Mutinynet', 'Labnet'] as const

/** Drawer row labels. Call sites still use the old settings names (`Testnet`, not `Testnet 4`). */
const NETWORK_DRAWER_BUTTON_LABEL: Record<string, string> = {
  Mainnet: 'Mainnet',
  Testnet: 'Testnet 4',
  Signet: 'Signet',
  Mutinynet: 'Mutinynet',
  Labnet: 'Labnet',
  Regtest: 'Regtest',
}

function networkDrawer(page: Page): Locator {
  return page.getByRole('dialog', { name: 'Network', exact: true })
}

/** Opens the header network drawer. Safe to call when it is already open. */
export async function openNetworkDrawer(page: Page): Promise<void> {
  const drawer = networkDrawer(page)
  if (await drawer.isVisible()) {
    if ((await drawer.getAttribute('data-motion')) === 'exit') {
      await expect(drawer).toBeHidden()
    } else {
      return
    }
  }
  await page.getByRole('button', { name: /^Network,/ }).click()
  await expect(drawer).toBeVisible()
}

async function closeNetworkDrawer(page: Page): Promise<void> {
  const drawer = networkDrawer(page)
  if (!(await drawer.isVisible())) return
  const backdrop = page.getByTestId('design-network-drawer-backdrop')
  const backdropBox = await backdrop.boundingBox()
  const drawerBox = await drawer.boundingBox()
  if (backdropBox == null || drawerBox == null) {
    await page.keyboard.press('Escape')
  } else {
    await backdrop.click({
      position: backdropClickClearOfPanel(backdropBox, {
        x: drawerBox.x - backdropBox.x,
        y: drawerBox.y - backdropBox.y,
        width: drawerBox.width,
        height: drawerBox.height,
      }),
    })
  }
  await expect(drawer).toBeHidden()
}

/**
 * The network drawer hangs from the center of the header, so the middle of the
 * full-width backdrop is the panel itself. Dismiss by clicking the veil beside it.
 */
export function backdropClickClearOfPanel(
  backdrop: { width: number; height: number },
  panel: { x: number; y: number; width: number; height: number },
): { x: number; y: number } {
  const margin = 8
  const y = clamp(backdrop.height / 2, margin, Math.max(margin, backdrop.height - margin))
  const panelLeft = panel.x
  const panelRight = panel.x + panel.width
  if (panelLeft >= margin * 2) {
    return { x: panelLeft / 2, y }
  }
  const clearOnRight = backdrop.width - panelRight
  if (clearOnRight >= margin * 2) {
    return { x: panelRight + clearOnRight / 2, y }
  }
  const belowPanel = panel.y + panel.height + margin
  if (belowPanel <= backdrop.height - margin) {
    return { x: clamp(backdrop.width / 2, margin, backdrop.width - margin), y: belowPanel }
  }
  return { x: margin, y: margin }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

async function expectNetworkSwitchIdle(page: Page, timeout: number): Promise<void> {
  await openNetworkDrawer(page)
  for (const name of SETTINGS_NETWORK_SWITCH_IDLE_BUTTONS) {
    await expect(settingsNetworkButton(page, name)).toBeEnabled({
      timeout,
    })
  }
}

/**
 * A network row in the header network drawer.
 * The drawer must already be open; use {@link clickSettingsNetworkButton} to open and select.
 */
export function settingsNetworkButton(page: Page, networkButtonName: string): Locator {
  const label = NETWORK_DRAWER_BUTTON_LABEL[networkButtonName] ?? networkButtonName
  return networkDrawer(page).getByRole('button', { name: label, exact: true })
}

/** Opens the network drawer and selects a network. */
export async function clickSettingsNetworkButton(
  page: Page,
  networkButtonName: string,
): Promise<void> {
  await openNetworkDrawer(page)
  await settingsNetworkButton(page, networkButtonName).click()
}

/**
 * After selecting a network, waits until the switch finishes:
 * non–feature-gated network rows are enabled again. Then closes the drawer.
 */
export async function waitForSettingsNetworkSwitchComplete(
  page: Page,
  timeout = 120_000,
): Promise<void> {
  await expectNetworkSwitchIdle(page, timeout)
  await closeNetworkDrawer(page)
}

/**
 * After Mainnet access is on, waits until no network switch is in progress and Mainnet is selectable.
 */
export async function waitForSettingsNetworkSwitchCompleteIncludingMainnet(
  page: Page,
  timeout = 120_000,
): Promise<void> {
  await expectNetworkSwitchIdle(page, timeout)
  await expect(settingsNetworkButton(page, 'Mainnet')).toBeEnabled({
    timeout,
  })
  await closeNetworkDrawer(page)
}

/**
 * After confirming an address type change on Settings, waits until the switch finishes.
 */
export async function waitForSettingsAddressTypeSwitchComplete(
  page: Page,
  timeout = 60_000,
): Promise<void> {
  await expect(page.getByRole('button', { name: 'Taproot (BIP86)' })).toBeEnabled({
    timeout,
  })
}

/** Selected network drawer row uses DesignNavButton `data-status="selected"`. */
export async function waitForSettingsNetworkModeButtonSelected(
  page: Page,
  networkButtonName: string,
  timeout = 120_000,
): Promise<void> {
  await openNetworkDrawer(page)
  await expect(settingsNetworkButton(page, networkButtonName)).toHaveAttribute(
    'data-status',
    'selected',
    { timeout },
  )
  await closeNetworkDrawer(page)
}
