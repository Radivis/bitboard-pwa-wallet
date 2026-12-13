import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithProviders } from '@/test-utils/test-providers'
// Harness must load before settings pages (registers vi.mock for stores/workers).
import {
  featureStoreState,
  mockWalletsState,
  nearZeroSecurityState,
  requestProductNoticeSync,
  resetSettingsPageTestState,
  walletStoreState,
} from '@/test-utils/settings-page-test-harness'
import { GITHUB_CHANGELOG_URL } from '@shared/public-links'
import { SettingsMainPage } from '@/pages/settings/SettingsMainPage'
import { SettingsSecurityPage } from '@/pages/settings/SettingsSecurityPage'
import { WALLET_EXPORT_REQUIRES_APP_PASSWORD_NOTE, WALLET_EXPORT_REQUIRES_APP_PASSWORD_NOTE_ID } from '@/components/settings/DataBackupsCard'
import { SettingsFeaturesPage } from '@/pages/settings/SettingsFeaturesPage'
import { SettingsAboutPage } from '@/pages/settings/SettingsAboutPage'

describe('Settings routes', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  beforeEach(() => {
    resetSettingsPageTestState()
  })

  describe('SettingsMainPage', () => {
    it('renders core main sections (Address Type hidden when SegWit feature is off)', () => {
      const { container } = renderWithProviders(<SettingsMainPage />)
      const designCards = container.querySelectorAll('[data-slot="design-card"]')
      expect(designCards[0]).toHaveTextContent('Currency / unit defaults')
      expect(screen.queryByText('Network')).not.toBeInTheDocument()
      expect(screen.queryByText('Address Type')).not.toBeInTheDocument()
      expect(screen.queryByText('Appearance')).not.toBeInTheDocument()
      expect(screen.getByText('Currency / unit defaults')).toBeInTheDocument()
      expect(
        screen.getByText(/Available options depend on the selected rate service/i),
      ).toBeInTheDocument()
      expect(screen.queryByRole('heading', { name: 'Security' })).not.toBeInTheDocument()
      expect(screen.queryByText('Data Backups')).not.toBeInTheDocument()
      expect(screen.queryByText('Receiving descriptor')).not.toBeInTheDocument()
    })

    it('shows Address Type card when SegWit addresses feature is enabled', () => {
      featureStoreState.isSegwitAddressesEnabled = true
      renderWithProviders(<SettingsMainPage />)
      expect(screen.getByText('Address Type')).toBeInTheDocument()
      expect(
        screen.getByRole('button', { name: 'Taproot (BIP86)' }),
      ).toBeInTheDocument()
    })

    it('hides Periodic sync card when periodic sync feature is disabled', () => {
      renderWithProviders(<SettingsMainPage />)
      expect(screen.queryByText('Periodic sync')).not.toBeInTheDocument()
    })

    it('shows Periodic sync card with on-chain row when feature is enabled', () => {
      featureStoreState.isPeriodicSyncEnabled = true
      renderWithProviders(<SettingsMainPage />)
      expect(screen.getByTestId('periodic-sync-row-onchain')).toBeInTheDocument()
      expect(screen.queryByTestId('periodic-sync-row-lightning')).not.toBeInTheDocument()
      expect(screen.queryByTestId('periodic-sync-row-arkade')).not.toBeInTheDocument()
      expect(screen.queryByTestId('periodic-sync-row-bark')).not.toBeInTheDocument()
    })

    it('shows Lightning and Arkade periodic sync rows when those features are enabled', () => {
      featureStoreState.isPeriodicSyncEnabled = true
      featureStoreState.isLightningEnabled = true
      featureStoreState.isArkadeEnabled = true
      renderWithProviders(<SettingsMainPage />)
      expect(screen.getByTestId('periodic-sync-row-onchain')).toBeInTheDocument()
      expect(screen.getByTestId('periodic-sync-row-lightning')).toBeInTheDocument()
      expect(screen.getByTestId('periodic-sync-row-arkade')).toBeInTheDocument()
      expect(screen.queryByTestId('periodic-sync-row-bark')).not.toBeInTheDocument()
    })

    it('shows a Bark periodic sync row when Bark is enabled', () => {
      featureStoreState.isPeriodicSyncEnabled = true
      featureStoreState.isBarkEnabled = true
      renderWithProviders(<SettingsMainPage />)
      expect(screen.getByTestId('periodic-sync-row-bark')).toBeInTheDocument()
    })

    it('changes currency defaults from the option menus', async () => {
      const user = userEvent.setup()
      renderWithProviders(<SettingsMainPage />)

      await user.click(screen.getByRole('button', { name: 'Default Bitcoin amount unit tsat' }))
      await user.click(screen.getByRole('option', { name: 'tBTC' }))
      expect(
        screen.getByRole('button', { name: 'Default Bitcoin amount unit tBTC' }),
      ).toBeInTheDocument()

      await user.click(screen.getByRole('button', { name: 'Currency rate data provider Kraken' }))
      await user.click(screen.getByRole('option', { name: 'CoinGecko' }))
      expect(
        screen.getByRole('button', { name: 'Currency rate data provider CoinGecko' }),
      ).toBeInTheDocument()

      await user.click(screen.getByRole('button', { name: 'Default fiat currency US Dollar (USD)' }))
      await user.click(screen.getByRole('option', { name: 'Euro (EUR)' }))
      expect(
        screen.getByRole('button', { name: 'Default fiat currency Euro (EUR)' }),
      ).toBeInTheDocument()
    })

    it('address type selector shows confirmation when wallet exists', async () => {
      featureStoreState.isSegwitAddressesEnabled = true
      const user = userEvent.setup()
      renderWithProviders(<SettingsMainPage />)

      await user.click(screen.getByRole('button', { name: 'SegWit (BIP84)' }))
      await waitFor(() => {
        expect(screen.getByTestId('confirmation-dialog')).toBeInTheDocument()
      })
      expect(screen.getByText('Change Address Type?')).toBeInTheDocument()
    })
  })

  describe('SettingsSecurityPage', () => {
    it('shows that wallet exports require an app password next to export when near-zero is active', () => {
      nearZeroSecurityState.active = true
      renderWithProviders(<SettingsSecurityPage />)
      const exportButton = screen.getByRole('button', { name: 'Export wallet data' })
      expect(exportButton).toHaveAttribute('data-type', 'primary')
      expect(exportButton).toBeDisabled()
      expect(screen.getByRole('button', { name: 'Import wallet backup' })).toBeEnabled()
      expect(
        screen.getByText(WALLET_EXPORT_REQUIRES_APP_PASSWORD_NOTE),
      ).toBeInTheDocument()
      expect(exportButton).toHaveAttribute(
        'aria-describedby',
        WALLET_EXPORT_REQUIRES_APP_PASSWORD_NOTE_ID,
      )
    })

    it('does not show the wallet-export password note when near-zero is inactive', () => {
      nearZeroSecurityState.active = false
      renderWithProviders(<SettingsSecurityPage />)
      expect(
        screen.queryByText(WALLET_EXPORT_REQUIRES_APP_PASSWORD_NOTE),
      ).not.toBeInTheDocument()
    })

    it('disables Change app password when there are no wallets', () => {
      mockWalletsState.data = []
      renderWithProviders(<SettingsSecurityPage />)
      expect(screen.getByRole('button', { name: 'Change app password' })).toBeDisabled()
    })

    it('enables Change app password when at least one wallet exists', () => {
      mockWalletsState.data = [
        { walletId: 1, name: 'Test', createdAt: new Date().toISOString() },
      ]
      renderWithProviders(<SettingsSecurityPage />)
      const changePasswordButton = screen.getByRole('button', { name: 'Change app password' })
      expect(changePasswordButton).toHaveAttribute('data-type', 'secondary')
      expect(changePasswordButton).toBeEnabled()
    })

    it('mentions lab data scope in Data Backups card', () => {
      renderWithProviders(<SettingsSecurityPage />)
      expect(
        screen.getByText(/Lab data is tied to wallets on this device/i),
      ).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Export lab data' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Import lab backup' })).toBeInTheDocument()
    })

    it('shows Set a real password when near-zero security mode is active', () => {
      nearZeroSecurityState.active = true
      mockWalletsState.data = []
      renderWithProviders(<SettingsSecurityPage />)
      expect(screen.getByRole('button', { name: 'Set a real password' })).toBeEnabled()
      expect(screen.queryByRole('button', { name: 'Change app password' })).not.toBeInTheDocument()
      expect(screen.getByTestId('settings-security-card')).toHaveClass('border-[var(--design-status-error-foreground)]')
    })

    it('does not highlight security card when near-zero security mode is inactive', () => {
      nearZeroSecurityState.active = false
      mockWalletsState.data = []
      renderWithProviders(<SettingsSecurityPage />)
      expect(screen.getByTestId('settings-security-card')).not.toHaveClass('border-[var(--design-status-error-foreground)]')
    })

    it('shows complete data wipe card with destructive border', () => {
      renderWithProviders(<SettingsSecurityPage />)
      const card = screen.getByTestId('complete-data-wipe-card')
      expect(card).toHaveClass('border-[var(--design-status-error-foreground)]')
      expect(card).toHaveTextContent('Danger zone')
    })

    it('keeps Delete all app data enabled in near-zero mode when there are no wallets', () => {
      nearZeroSecurityState.active = true
      mockWalletsState.data = []
      renderWithProviders(<SettingsSecurityPage />)
      const deleteAllAppDataButton = screen.getByRole('button', { name: 'Delete all app data' })
      expect(deleteAllAppDataButton).toBeEnabled()
      expect(deleteAllAppDataButton.querySelector('svg')).not.toBeNull()
      expect(deleteAllAppDataButton).toHaveTextContent('Delete all app data')
      expect(screen.getByRole('button', { name: 'Export wallet data' })).toBeDisabled()
      expect(screen.getByRole('button', { name: 'Import wallet backup' })).toBeEnabled()
    })

    it('disables Delete all app data when wallets exist but the wallet is locked', () => {
      mockWalletsState.data = [
        { walletId: 1, name: 'Test', createdAt: new Date().toISOString() },
      ]
      walletStoreState.walletStatus = 'locked'
      renderWithProviders(<SettingsSecurityPage />)
      expect(screen.getByRole('button', { name: 'Delete all app data' })).toBeDisabled()
    })
  })

  describe('SettingsFeaturesPage', () => {
    function featureCard(title: string) {
      const card = screen.getByText(title).closest('[data-slot="design-card"]')
      expect(card).toBeTruthy()
      return card as HTMLElement
    }

    it('groups optional features into layer 1, layer 2, and general cards', () => {
      renderWithProviders(<SettingsFeaturesPage />)

      const pageTitle = screen.getByRole('heading', { name: 'Features', level: 2 })
      const pageDescription = screen.getByText('Enable optional wallet capabilities.')
      expect(
        pageTitle.compareDocumentPosition(pageDescription) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
      expect(pageDescription.closest('[data-slot="design-card"]')).toBeNull()

      const layer1 = featureCard('Layer 1 Features')
      expect(within(layer1).getByText('Basic Bitcoin wallet functionality')).toBeInTheDocument()
      expect(within(layer1).getByText('Mainnet access')).toBeInTheDocument()
      expect(within(layer1).getByText('SegWit addresses')).toBeInTheDocument()
      expect(within(layer1).getByText('UTXO selection')).toBeInTheDocument()
      expect(within(layer1).queryByText('Arkade')).not.toBeInTheDocument()

      const layer2 = featureCard('Layer 2 Features')
      expect(
        within(layer2).getByText('Additional networks for faster and cheaper transactions'),
      ).toBeInTheDocument()
      expect(within(layer2).getByText('Arkade')).toBeInTheDocument()
      expect(within(layer2).getByText('Bark')).toBeInTheDocument()
      expect(within(layer2).getByText('Lightning')).toBeInTheDocument()
      expect(within(layer2).queryByText('Periodic sync')).not.toBeInTheDocument()

      const general = featureCard('General Features')
      expect(within(general).getByText('Not specific to layer 1 or layer 2')).toBeInTheDocument()
      expect(within(general).getByText('Periodic sync')).toBeInTheDocument()
      expect(within(general).queryByText('Security notices')).not.toBeInTheDocument()
      expect(within(general).queryByText('Announcements')).not.toBeInTheDocument()

      const inbox = featureCard('Inbox Features')
      expect(
        within(inbox).getByText('What types of notifications land in your inbox'),
      ).toBeInTheDocument()
      expect(within(inbox).getByText('Security notices')).toBeInTheDocument()
      expect(within(inbox).getByText('Announcements')).toBeInTheDocument()

      const developers = featureCard('Only for developers')
      expect(developers.querySelector('[data-slot="design-card-description"]')).toBeNull()
      expect(within(developers).getByText('Regtest mode')).toBeInTheDocument()
      expect(
        general.compareDocumentPosition(inbox) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
      expect(
        inbox.compareDocumentPosition(developers) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
    })

    function featureOnButton(name: string) {
      return within(screen.getByRole('group', { name })).getByRole('button', { name: 'On' })
    }

    it('opens Mainnet access confirmation modal when enabling the toggle', async () => {
      const user = userEvent.setup()
      renderWithProviders(<SettingsFeaturesPage />)

      await user.click(featureOnButton('Enable Mainnet access'))

      expect(
        screen.getByRole('heading', { name: 'Mainnet access', level: 2 }),
      ).toBeInTheDocument()
      expect(
        screen.getByRole('button', { name: 'Activate access' }),
      ).toBeDisabled()
    })

    it('enables Activate access after acknowledging risks', async () => {
      const user = userEvent.setup()
      renderWithProviders(<SettingsFeaturesPage />)

      await user.click(featureOnButton('Enable Mainnet access'))
      await user.click(
        screen.getByRole('checkbox', {
          name: /I understand the risks and have a seed phrase backup ready/,
        }),
      )

      const activate = screen.getByRole('button', { name: 'Activate access' })
      await expect(activate).toBeEnabled()
      await user.click(activate)

      expect(featureStoreState.setIsMainnetAccessEnabled).toHaveBeenCalledWith(true)
    })

    it('opens Arkade confirmation modal when enabling the toggle', async () => {
      const user = userEvent.setup()
      renderWithProviders(<SettingsFeaturesPage />)

      await user.click(featureOnButton('Enable Arkade offchain layer'))

      expect(
        screen.getByRole('heading', { name: 'Enable Arkade', level: 2 }),
      ).toBeInTheDocument()
      expect(screen.getByText(/Arkade support is brand new/i)).toBeInTheDocument()
      expect(screen.getByText(/Signet is strongly advised/i)).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Enable Arkade' })).toBeDisabled()
      expect(featureStoreState.setIsArkadeEnabled).not.toHaveBeenCalled()
    })

    it('enables periodic sync when the feature toggle is switched on', async () => {
      const user = userEvent.setup()
      renderWithProviders(<SettingsFeaturesPage />)

      await user.click(featureOnButton('Enable periodic sync'))

      expect(featureStoreState.setIsPeriodicSyncEnabled).toHaveBeenCalledWith(true)
    })

    it('keeps announcements off until the switch is turned on', async () => {
      const user = userEvent.setup()
      renderWithProviders(<SettingsFeaturesPage />)

      const announcements = screen.getByRole('group', { name: 'Enable announcements' })
      expect(within(announcements).getByRole('button', { name: 'Off' })).toHaveAttribute(
        'aria-pressed',
        'true',
      )

      await user.click(within(announcements).getByRole('button', { name: 'On' }))

      expect(featureStoreState.setIsAnnouncementsEnabled).toHaveBeenCalledWith(true)
      expect(requestProductNoticeSync).toHaveBeenCalled()
    })

    it('keeps security notices on until the risk is acknowledged', async () => {
      const user = userEvent.setup()
      renderWithProviders(<SettingsFeaturesPage />)

      const securityNotices = screen.getByRole('group', { name: 'Enable security notices' })
      expect(within(securityNotices).getByRole('button', { name: 'On' })).toHaveAttribute(
        'aria-pressed',
        'true',
      )

      await user.click(within(securityNotices).getByRole('button', { name: 'Off' }))

      expect(featureStoreState.setIsSecurityNoticesEnabled).not.toHaveBeenCalled()
      const turnOff = screen.getByRole('button', { name: 'Turn off security notices' })
      expect(turnOff).toBeDisabled()

      await user.click(
        screen.getByRole('checkbox', {
          name: 'I understand that missing security notices is risky',
        }),
      )

      expect(turnOff).toBeEnabled()
      await user.click(turnOff)

      expect(featureStoreState.setIsSecurityNoticesEnabled).toHaveBeenCalledWith(false)
      expect(requestProductNoticeSync).not.toHaveBeenCalled()
    })

    it('downloads security notices again when the switch is turned back on', async () => {
      const user = userEvent.setup()
      featureStoreState.isSecurityNoticesEnabled = false
      renderWithProviders(<SettingsFeaturesPage />)

      const securityNotices = screen.getByRole('group', { name: 'Enable security notices' })
      await user.click(within(securityNotices).getByRole('button', { name: 'On' }))

      expect(featureStoreState.setIsSecurityNoticesEnabled).toHaveBeenCalledWith(true)
      expect(requestProductNoticeSync).toHaveBeenCalled()
    })

    it('opens Bark confirmation modal when enabling the toggle', async () => {
      const user = userEvent.setup()
      renderWithProviders(<SettingsFeaturesPage />)

      const barkOn = featureOnButton('Enable Bark rail')
      expect(barkOn).toHaveAttribute('aria-pressed', 'false')

      await user.click(barkOn)

      expect(screen.getByRole('heading', { name: 'Enable Bark', level: 2 })).toBeInTheDocument()
      expect(screen.getByText(/Bark support is brand new/i)).toBeInTheDocument()
      expect(screen.getByText(/Signet is strongly advised/i)).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Enable Bark' })).toBeDisabled()
      expect(featureStoreState.setIsBarkEnabled).not.toHaveBeenCalled()
    })

    it('enables Bark after acknowledging the new-feature warning', async () => {
      const user = userEvent.setup()
      renderWithProviders(<SettingsFeaturesPage />)

      await user.click(featureOnButton('Enable Bark rail'))
      await user.click(
        screen.getByRole('checkbox', {
          name: /I understand Bark is new/i,
        }),
      )

      const enableBark = screen.getByRole('button', { name: 'Enable Bark' })
      await expect(enableBark).toBeEnabled()
      await user.click(enableBark)

      expect(featureStoreState.setIsBarkEnabled).toHaveBeenCalledWith(true)
    })

    it('enables Arkade after acknowledging the new-feature warning', async () => {
      const user = userEvent.setup()
      renderWithProviders(<SettingsFeaturesPage />)

      await user.click(featureOnButton('Enable Arkade offchain layer'))
      await user.click(
        screen.getByRole('checkbox', {
          name: /I understand Arkade is new/i,
        }),
      )

      const enableArkade = screen.getByRole('button', { name: 'Enable Arkade' })
      await expect(enableArkade).toBeEnabled()
      await user.click(enableArkade)

      expect(featureStoreState.setIsArkadeEnabled).toHaveBeenCalledWith(true)
    })
  })

  describe('SettingsAboutPage', () => {
    it('shows About, legal hub, and privacy policy link', () => {
      renderWithProviders(<SettingsAboutPage />)
      expect(screen.getByRole('heading', { name: 'About', level: 2 })).toBeInTheDocument()
      expect(document.getElementById('legal-notice')).toBeTruthy()
      const privacyPolicyLink = screen.getByRole('link', { name: /privacy policy/i })
      expect(privacyPolicyLink).toHaveAttribute('href', '/privacy')
      const changelogLink = screen.getByRole('link', { name: 'Changelog' })
      expect(changelogLink).toHaveAttribute('href', GITHUB_CHANGELOG_URL)
    })

    it('shows Developer Contact Info card', () => {
      renderWithProviders(<SettingsAboutPage />)
      const devContactHeading = screen.getByText('Developer Contact Info')
      expect(devContactHeading).toBeInTheDocument()
      const devContactCard = devContactHeading.closest('[data-slot="design-card"]')
      expect(devContactCard).toBeTruthy()
      expect(within(devContactCard as HTMLElement).getByText('Michael Hrenka')).toBeInTheDocument()
      expect(
        within(devContactCard as HTMLElement).getByRole('link', {
          name: 'michael.hrenka@protonmail.com',
        }),
      ).toBeInTheDocument()
    })
  })
})
