import { ArrowLeft } from 'lucide-react';
import { LegalLocaleSwitcherLanding } from '@/src/components/LegalLocaleSwitcherLanding';
import { useLegalLocale } from '@shared/legal-locale';
import { PrivacyPolicyLayout } from '@shared/privacy/PrivacyPolicyLayout';
import { PrivacyPolicyDe } from '@shared/privacy/PrivacyPolicyDe';
import { PrivacyPolicyEn } from '@shared/privacy/PrivacyPolicyEn';
import { PrivacyPolicyChanges } from '@shared/privacy/PrivacyPolicyChanges';

export function PrivacyLandingPage() {
  const { locale, setLocale } = useLegalLocale();

  return (
    <div className="min-h-screen bg-zinc-950 text-white font-sans">
      <div className="max-w-4xl mx-auto px-6 py-12">
        <a
          href="/"
          className="inline-flex items-center gap-2 text-sm text-gray-400 hover:text-white mb-8"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden />
          Back to home
        </a>

        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-end mb-6">
          <LegalLocaleSwitcherLanding
            activeLocale={locale}
            onLocaleChange={setLocale}
            ariaLabel="Privacy policy language"
          />
        </div>

        <PrivacyPolicyLayout surface="landing">
          {locale === 'de' ? <PrivacyPolicyDe /> : <PrivacyPolicyEn />}
        </PrivacyPolicyLayout>
        <div className="mt-10">
          <PrivacyPolicyChanges locale={locale} />
        </div>
      </div>
    </div>
  );
}
