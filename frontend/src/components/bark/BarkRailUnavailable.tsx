import { Link } from '@tanstack/react-router'
import { DesignButton } from '@/components/design/DesignButton'
import { PageHeader } from '@/components/PageHeader'
import { DesignCardDescription } from '@/components/design/DesignCard'

type BarkRailBackLink = '/wallet' | '/wallet/management'

export function BarkRailUnavailable({
  title,
  message,
  backTo,
  backLabel,
  testId,
}: {
  title: string
  message: string
  backTo: BarkRailBackLink
  backLabel: string
  testId?: string
}) {
  return (
    <div className="space-y-4">
      <PageHeader title={title} />
      <DesignCardDescription  data-testid={testId}>
        {message}
      </DesignCardDescription>
      <DesignButton type="button" appearance="secondary" asChild>
        <Link to={backTo}>{backLabel}</Link>
      </DesignButton>
    </div>
  )
}
