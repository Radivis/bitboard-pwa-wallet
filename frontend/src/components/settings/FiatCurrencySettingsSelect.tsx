import type { UseQueryResult } from '@tanstack/react-query'
import { DesignOptionMenu, type DesignOptionMenuOption } from '@/components/design/DesignOptionMenu'
import type { FiatProviderCurrenciesData } from '@/lib/fiat/fiat-provider-currencies'
import {
  type FiatCurrencyCode,
  getFiatCurrencyUiMeta,
} from '@/lib/fiat/supported-fiat-currencies'
import { DesignCardDescription } from '@/components/design/DesignCard'

export type FiatProviderSupportedCurrenciesQueryState = Pick<
  UseQueryResult<FiatProviderCurrenciesData>,
  'isPending' | 'isError' | 'isSuccess' | 'data'
>

type FiatCurrencySettingsSelectProps = {
  defaultFiatCurrency: FiatCurrencyCode
  onDefaultFiatCurrencyChange: (fiatCurrencyCode: FiatCurrencyCode) => void
  supportedCurrenciesQuery: FiatProviderSupportedCurrenciesQueryState
}

function fiatCurrencyOptionLabel(fiatCurrencyCode: FiatCurrencyCode): string {
  const { label } = getFiatCurrencyUiMeta(fiatCurrencyCode)
  return `${label} (${fiatCurrencyCode})`
}

function fiatCurrencyMenuOptions(
  defaultFiatCurrency: FiatCurrencyCode,
  supportedCurrenciesQuery: FiatProviderSupportedCurrenciesQueryState,
): readonly DesignOptionMenuOption<FiatCurrencyCode>[] {
  if (supportedCurrenciesQuery.isPending) {
    return [
      {
        value: defaultFiatCurrency,
        label: `Loading options… (${defaultFiatCurrency})`,
      },
    ]
  }

  if (supportedCurrenciesQuery.isError) {
    return [
      {
        value: defaultFiatCurrency,
        label: `${defaultFiatCurrency} (list unavailable)`,
      },
    ]
  }

  const providerSupportedFiatCodes = supportedCurrenciesQuery.data?.codes ?? []
  if (providerSupportedFiatCodes.length === 0) {
    return [
      {
        value: defaultFiatCurrency,
        label: `No currencies reported (${defaultFiatCurrency})`,
      },
    ]
  }

  const codesIncludingCurrent = providerSupportedFiatCodes.includes(defaultFiatCurrency)
    ? providerSupportedFiatCodes
    : [defaultFiatCurrency, ...providerSupportedFiatCodes]

  return codesIncludingCurrent.map((fiatCurrencyCode) => ({
    value: fiatCurrencyCode,
    label: fiatCurrencyOptionLabel(fiatCurrencyCode),
  }))
}

export function FiatCurrencySettingsSelect({
  defaultFiatCurrency,
  onDefaultFiatCurrencyChange,
  supportedCurrenciesQuery,
}: FiatCurrencySettingsSelectProps) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
      <DesignCardDescription>Default fiat currency</DesignCardDescription>
      <DesignOptionMenu
        className="w-full sm:w-auto sm:min-w-56"
        ariaLabel="Default fiat currency"
        value={defaultFiatCurrency}
        options={fiatCurrencyMenuOptions(defaultFiatCurrency, supportedCurrenciesQuery)}
        onValueChange={onDefaultFiatCurrencyChange}
      />
    </div>
  )
}
