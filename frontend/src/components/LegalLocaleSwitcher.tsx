import { DesignSwitch, type DesignSwitchOption } from '@/components/design/DesignSwitch'
import {
  LEGAL_NOTICE_FLAG_DE,
  LEGAL_NOTICE_FLAG_EN,
  type LegalLocale,
} from '@/lib/shared/legal-locale'

const LEGAL_LOCALE_OPTIONS: readonly DesignSwitchOption<LegalLocale>[] = [
  {
    value: 'de',
    label: 'Deutsch',
    showLabel: true,
    icon: <span aria-hidden>{LEGAL_NOTICE_FLAG_DE}</span>,
  },
  {
    value: 'en',
    label: 'English',
    showLabel: true,
    icon: <span aria-hidden>{LEGAL_NOTICE_FLAG_EN}</span>,
  },
]

export function LegalLocaleSwitcher({
  activeLocale,
  onLocaleChange,
  ariaLabel,
}: {
  activeLocale: LegalLocale
  onLocaleChange: (locale: LegalLocale) => void
  ariaLabel: string
}) {
  return (
    <DesignSwitch
      aria-label={ariaLabel}
      value={activeLocale}
      onValueChange={onLocaleChange}
      options={LEGAL_LOCALE_OPTIONS}
    />
  )
}
