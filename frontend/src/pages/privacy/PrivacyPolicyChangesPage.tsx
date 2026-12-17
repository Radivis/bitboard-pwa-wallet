import { Shield } from 'lucide-react'
import { PageHeader } from '@/components/PageHeader'
import { LegalLocaleSwitcher } from '@/components/LegalLocaleSwitcher'
import { DesignCardDescription } from '@/components/design/DesignCard'
import { PrivacyPolicyChanges } from '@shared/privacy/PrivacyPolicyChanges'
import { useLegalLocale } from '@shared/legal-locale'
import {
  PRIVACY_SHARED_LANGUAGE_USER_NOTE_DE,
  PRIVACY_SHARED_LANGUAGE_USER_NOTE_EN,
} from '@shared/privacy/privacy-language-notes'
import { useResolvedTheme } from '@/stores/themeStore'
import { privacyPolicyProseDiffByLocale } from '@/pages/privacy/generated/privacy-policy-prose-diff'
import { PrivacyPolicyProseDiff } from '@/pages/privacy/PrivacyPolicyProseDiff'

export function PrivacyPolicyChangesPage() {
  const { locale, setLocale } = useLegalLocale()
  const colorScheme = useResolvedTheme()
  const title = locale === 'de' ? 'Änderungen der Datenschutzerklärung' : 'Privacy policy changes'
  const privacyLanguageNote =
    locale === 'de' ? PRIVACY_SHARED_LANGUAGE_USER_NOTE_DE : PRIVACY_SHARED_LANGUAGE_USER_NOTE_EN
  return (
    <div className="space-y-6">
      <PageHeader title={title} icon={Shield} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <DesignCardDescription>{privacyLanguageNote}</DesignCardDescription>
        <LegalLocaleSwitcher
          activeLocale={locale}
          onLocaleChange={setLocale}
          ariaLabel="Privacy policy language"
        />
      </div>
      <PrivacyPolicyChanges locale={locale} />
      <PrivacyPolicyProseDiff
        locale={locale}
        unifiedDiff={privacyPolicyProseDiffByLocale[locale]}
        colorScheme={colorScheme}
      />
    </div>
  )
}
