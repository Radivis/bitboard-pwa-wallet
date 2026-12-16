import { useQuery, useQueryClient } from '@tanstack/react-query'
import { DesignBanner } from '@/components/design/DesignBanner'
import { ensureSchemaAndDataMigrated, getDatabase } from '@/db/database'
import { readSetting, writeSetting } from '@/db/settings-rows'
import {
  PRIVACY_POLICY_REVISION_ID,
  PRIVACY_POLICY_REVISION_SETTING_KEY,
} from '@/lib/inbox/product-notice-constants'

const privacyRevisionQueryKey = ['privacy-policy-revision-dismissed'] as const

export function PrivacyPolicyChangeBanner() {
  const queryClient = useQueryClient()
  const dismissedQuery = useQuery({
    queryKey: privacyRevisionQueryKey,
    queryFn: async () => {
      await ensureSchemaAndDataMigrated()
      const storedRevision = await readSetting(
        getDatabase(),
        PRIVACY_POLICY_REVISION_SETTING_KEY,
      )
      return storedRevision === PRIVACY_POLICY_REVISION_ID
    },
  })

  if (dismissedQuery.data !== false) return null

  const dismiss = () => {
    void writeSetting(
      getDatabase(),
      PRIVACY_POLICY_REVISION_SETTING_KEY,
      PRIVACY_POLICY_REVISION_ID,
    ).then(() => {
      queryClient.setQueryData(privacyRevisionQueryKey, true)
    })
  }

  return (
    <DesignBanner
      role="region"
      aria-label="Privacy policy changes"
      status="info"
      className="mx-4 mt-4"
      title="The privacy policy has changes to review"
      primaryAction={{
        label: 'Review changes',
        to: '/privacy/changes',
        onClick: dismiss,
      }}
      secondaryAction={{
        label: 'Dismiss',
        onClick: dismiss,
      }}
    />
  )
}
