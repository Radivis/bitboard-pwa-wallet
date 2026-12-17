import { Info } from 'lucide-react'
import { GITHUB_CHANGELOG_URL } from '@shared/public-links'
import { PageHeader } from '@/components/PageHeader'
import { AppDescription } from '@/components/AppDescription'
import {
  DesignCard,
  DesignCardContent,
  DesignCardHeader,
  DesignCardTitle,
} from '@/components/design/DesignCard'
import { DeveloperContactCard } from '@/components/DeveloperContactCard'
import { LegalNoticeCard } from '@/components/LegalNoticeCard'

const aboutExternalLinkClass = 'text-link underline-offset-4 hover:underline'

export function SettingsAboutPage() {
  return (
    <div className="space-y-6">
      <PageHeader title="About" icon={Info} />

      <DesignCard>
        <DesignCardHeader>
          <DesignCardTitle>About</DesignCardTitle>
        </DesignCardHeader>
        <DesignCardContent className="design-type-regular gap-2 text-[var(--design-text-card-description)]">
          <p>Bitcoin Codex</p>
          <AppDescription />
          <p>Version {import.meta.env.VITE_APP_VERSION}</p>
          <p>
            <a
              className={aboutExternalLinkClass}
              href={GITHUB_CHANGELOG_URL}
              target="_blank"
              rel="noopener noreferrer"
            >
              Changelog
            </a>
          </p>
        </DesignCardContent>
      </DesignCard>

      <DeveloperContactCard />

      <LegalNoticeCard />
    </div>
  )
}
