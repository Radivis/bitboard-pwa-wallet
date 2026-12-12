import { Settings } from 'lucide-react'
import { PageHeader } from '@/components/PageHeader'
import { InfomodeWrapper } from '@/components/infomode/InfomodeWrapper'
import {
  DesignCard,
  DesignCardContent,
  DesignCardDescription,
  DesignCardHeader,
  DesignCardTitle,
} from '@/components/design/DesignCard'
import { DesignOptionMenu } from '@/components/design/DesignOptionMenu'
import { AddressTypeSelector } from '@/components/settings/AddressTypeSelector'
import { EsploraUrlSettings } from '@/components/settings/EsploraUrlSettings'
import { PeriodicSyncSettings } from '@/components/settings/PeriodicSyncSettings'
import { useFeatureStore } from '@/stores/featureStore'
import { useBitcoinDisplayUnitStore } from '@/stores/bitcoinDisplayUnitStore'
import { useFiatDenominationStore } from '@/stores/fiatDenominationStore'
import { useFiatProviderSupportedCurrenciesQuery } from '@/hooks/useFiatProviderSupportedCurrenciesQuery'
import { FiatCurrencySettingsSelect } from '@/components/settings/FiatCurrencySettingsSelect'
import {
  FIAT_RATE_PROVIDER_IDS,
  FIAT_RATE_PROVIDER_LABELS,
} from '@/lib/fiat/fiat-rate-service-whitelist'
import {
  BITCOIN_DISPLAY_UNITS,
  getPrefixedBitcoinDisplayUnitLabel,
} from '@/lib/wallet/bitcoin-display-unit'
import { selectCommittedNetworkMode, useWalletStore } from '@/stores/walletStore'

export function SettingsMainPage() {
  const isSegwitAddressesEnabled = useFeatureStore((featureState) => featureState.isSegwitAddressesEnabled)
  const isPeriodicSyncEnabled = useFeatureStore((featureState) => featureState.isPeriodicSyncEnabled)
  const defaultBitcoinUnit = useBitcoinDisplayUnitStore((bitcoinDisplayUnitState) => bitcoinDisplayUnitState.defaultBitcoinUnit)
  const setDefaultBitcoinUnit = useBitcoinDisplayUnitStore(
    (bitcoinDisplayUnitState) => bitcoinDisplayUnitState.setDefaultBitcoinUnit,
  )
  const defaultFiatCurrency = useFiatDenominationStore((fiatDenominationState) => fiatDenominationState.defaultFiatCurrency)
  const setDefaultFiatCurrency = useFiatDenominationStore(
    (fiatDenominationState) => fiatDenominationState.setDefaultFiatCurrency,
  )
  const fiatRateProvider = useFiatDenominationStore((fiatDenominationState) => fiatDenominationState.fiatRateProvider)
  const setFiatRateProvider = useFiatDenominationStore((fiatDenominationState) => fiatDenominationState.setFiatRateProvider)

  const networkMode = useWalletStore(selectCommittedNetworkMode)
  const fiatProviderSupportedCurrenciesQuery = useFiatProviderSupportedCurrenciesQuery(
    fiatRateProvider,
  )
  const bitcoinUnitOptions = BITCOIN_DISPLAY_UNITS.map((unit) => ({
    value: unit,
    label: getPrefixedBitcoinDisplayUnitLabel(unit, networkMode),
  }))
  const fiatRateProviderOptions = FIAT_RATE_PROVIDER_IDS.map((providerId) => ({
    value: providerId,
    label: FIAT_RATE_PROVIDER_LABELS[providerId],
  }))

  return (
    <div className="space-y-6">
      <PageHeader title="Settings" icon={Settings} variant="area" />

      <DesignCard>
        <DesignCardHeader>
          <DesignCardTitle>Currency / unit defaults</DesignCardTitle>
          <DesignCardDescription>
            Default Bitcoin display unit, fiat currency for mainnet conversion, and which
            public ticker feeds indicative amounts. On mainnet you can still switch between
            Bitcoin and fiat display on Dashboard, Send, and Receive.
          </DesignCardDescription>
        </DesignCardHeader>
        <DesignCardContent className="space-y-6">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <DesignCardDescription>Default Bitcoin unit</DesignCardDescription>
            <DesignOptionMenu
              className="w-full sm:w-auto sm:min-w-40"
              ariaLabel="Default Bitcoin amount unit"
              value={defaultBitcoinUnit}
              options={bitcoinUnitOptions}
              onValueChange={setDefaultBitcoinUnit}
            />
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <DesignCardDescription>Currency rate service</DesignCardDescription>
            <DesignOptionMenu
              className="w-full sm:w-auto sm:min-w-48"
              ariaLabel="Currency rate data provider"
              value={fiatRateProvider}
              options={fiatRateProviderOptions}
              onValueChange={setFiatRateProvider}
            />
          </div>
          <div className="flex flex-col gap-2">
            <FiatCurrencySettingsSelect
              defaultFiatCurrency={defaultFiatCurrency}
              onDefaultFiatCurrencyChange={setDefaultFiatCurrency}
              supportedCurrenciesQuery={fiatProviderSupportedCurrenciesQuery}
            />
            <DesignCardDescription className="sm:text-right">
              Available options depend on the selected rate service.
            </DesignCardDescription>
            {fiatProviderSupportedCurrenciesQuery.isError ? (
              <p className="design-type-regular text-[var(--design-status-error-foreground)] sm:text-right" role="alert">
                Could not load the currency list for this service. Try again or pick
                another rate service.
              </p>
            ) : null}
          </div>
        </DesignCardContent>
      </DesignCard>

      {isSegwitAddressesEnabled ? (
        <InfomodeWrapper
          infoId="settings-address-type-card"
          infoTitle="Address type"
          infoText="This setting controls how Bitcoin Codex derives new receiving addresses from your seed—Taproot (BIP86) versus SegWit (BIP84). Both are standard and secure; they produce different address shapes. Changing it does not delete money you already received on the other style, but day-to-day you usually stick to one type for simplicity."
          className="rounded-xl"
        >
          <DesignCard>
            <DesignCardHeader>
              <DesignCardTitle>Address Type</DesignCardTitle>
              <DesignCardDescription>
                Choose the address format for new wallets.
              </DesignCardDescription>
            </DesignCardHeader>
            <DesignCardContent>
              <AddressTypeSelector />
            </DesignCardContent>
          </DesignCard>
        </InfomodeWrapper>
      ) : null}

      {isPeriodicSyncEnabled ? <PeriodicSyncSettings /> : null}

      <EsploraUrlSettings />
    </div>
  )
}
