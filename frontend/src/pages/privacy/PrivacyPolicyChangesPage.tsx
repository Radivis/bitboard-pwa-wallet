import { Shield } from 'lucide-react'
import { PageHeader } from '@/components/PageHeader'
import { PrivacyPolicyChanges } from '@shared/privacy/PrivacyPolicyChanges'
import { useLegalLocale } from '@shared/legal-locale'
import { useResolvedTheme } from '@/stores/themeStore'
import { privacyPolicyProseDiffByLocale } from '@/pages/privacy/generated/privacy-policy-prose-diff'
import { PrivacyPolicyProseDiff } from '@/pages/privacy/PrivacyPolicyProseDiff'

export function PrivacyPolicyChangesPage() {
  const { locale } = useLegalLocale()
  const colorScheme = useResolvedTheme()
  const title = locale === 'de' ? 'Änderungen der Datenschutzerklärung' : 'Privacy policy changes'
  return (
    <div className="space-y-6">
      <PageHeader title={title} icon={Shield} />
      <PrivacyPolicyChanges />
      <PrivacyPolicyProseDiff
        locale={locale}
        unifiedDiff={privacyPolicyProseDiffByLocale[locale]}
        colorScheme={colorScheme}
      />
    </div>
  )
}
