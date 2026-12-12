import { Shield } from 'lucide-react'
import { PageHeader } from '@/components/PageHeader'
import { PrivacyPolicyChanges } from '@shared/privacy/PrivacyPolicyChanges'
import { useLegalLocale } from '@shared/legal-locale'

export function PrivacyPolicyChangesPage() {
  const { locale } = useLegalLocale()
  const title = locale === 'de' ? 'Änderungen der Datenschutzerklärung' : 'Privacy policy changes'
  return (
    <div className="space-y-6">
      <PageHeader title={title} icon={Shield} />
      <PrivacyPolicyChanges />
    </div>
  )
}
