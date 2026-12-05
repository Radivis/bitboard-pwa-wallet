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
  await page.getByTestId('design-network-drawer-backdrop').click()
  await expect(drawer).toBeHidden()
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
