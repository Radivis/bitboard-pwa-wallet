/**
 * Privacy policy body lives in `PrivacyPolicyDe` / `PrivacyPolicyEn` (locale documents).
 * Broader i18next adoption elsewhere is planned where appropriate; legal prose stays
 * versioned per locale for clarity and review.
 */
import { Shield } from 'lucide-react'
import { PageHeader } from '@/components/PageHeader'
import { LegalLocaleSwitcher } from '@/components/LegalLocaleSwitcher'
import {
  PRIVACY_PAGE_TITLE_DE,
  PRIVACY_PAGE_TITLE_EN,
  useLegalLocale,
} from '@shared/legal-locale'
import {
  PRIVACY_SHARED_LANGUAGE_USER_NOTE_DE,
  PRIVACY_SHARED_LANGUAGE_USER_NOTE_EN,
} from '@shared/privacy/privacy-language-notes'
import { PrivacyPolicyLayout } from '@shared/privacy/PrivacyPolicyLayout'
import { PrivacyPolicyDe } from '@shared/privacy/PrivacyPolicyDe'
import { PrivacyPolicyEn } from '@shared/privacy/PrivacyPolicyEn'
import { DesignCardDescription } from '@/components/design/DesignCard'
import { Link } from '@tanstack/react-router'


export function PrivacyPage() {
  const { locale, setLocale } = useLegalLocale()
  const title =
    locale === 'de' ? PRIVACY_PAGE_TITLE_DE : PRIVACY_PAGE_TITLE_EN
  const privacyLanguageNote =
    locale === 'de'
      ? PRIVACY_SHARED_LANGUAGE_USER_NOTE_DE
      : PRIVACY_SHARED_LANGUAGE_USER_NOTE_EN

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

      <PrivacyPolicyLayout surface="app">
        {locale === 'de' ? <PrivacyPolicyDe /> : <PrivacyPolicyEn />}
      </PrivacyPolicyLayout>
      <p className="design-type-regular">
        <Link className="text-link underline underline-offset-4" to="/privacy/changes">
          {locale === 'de' ? 'Änderungen der Datenschutzerklärung' : 'Privacy policy changes'}
        </Link>
      </p>
    </div>
  )
}
