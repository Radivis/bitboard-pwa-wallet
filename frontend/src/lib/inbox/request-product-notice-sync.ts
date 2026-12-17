import { verifyEvent } from 'nostr-tools'
import { appQueryClient } from '@/lib/shared/app-query-client'
import { ensureSchemaAndDataMigrated, getDatabase } from '@/db/database'
import { inboxKeys } from '@/db/query-keys'
import { syncProductNotices } from '@/lib/inbox/sync-product-notices'
import { waitForPersistedStoreHydration } from '@/lib/settings/persisted-store-hydration'
import { useFeatureStore } from '@/stores/featureStore'
import { useInboxStore } from '@/stores/inboxStore'
import { withNostrNoticeQuery } from '@/workers/nostr-notice-worker-client'

let productNoticeSyncInFlight: Promise<void> | null = null

/** One startup or toggle-on sync. Overlapping calls share the same run. */
export function requestProductNoticeSync(): Promise<void> {
  if (productNoticeSyncInFlight) return productNoticeSyncInFlight
  productNoticeSyncInFlight = runProductNoticeSync().finally(() => {
    productNoticeSyncInFlight = null
  })
  return productNoticeSyncInFlight
}

async function runProductNoticeSync(): Promise<void> {
  try {
    // Both switches live in SQLite. Reading them before hydration still sees
    // the defaults, so a startup sync would skip announcements.
    await waitForPersistedStoreHydration(useFeatureStore)
    await ensureSchemaAndDataMigrated()
    const { isAnnouncementsEnabled, isSecurityNoticesEnabled } = useFeatureStore.getState()
    if (!isSecurityNoticesEnabled && !isAnnouncementsEnabled) return
    useInboxStore.getState().reportDownloadChecking()
    const result = await withNostrNoticeQuery((query) =>
      syncProductNotices({
        walletDb: getDatabase(),
        announcementsEnabled: isAnnouncementsEnabled,
        securityNoticesEnabled: isSecurityNoticesEnabled,
        isDevBuild: import.meta.env.DEV,
        query,
        verifyEvent,
        receivedAt: new Date().toISOString(),
      }),
    )
    if (result === 'kind5-fetch-failed') {
      console.error(
        'Product notice deletion fetch failed; downloaded notes using stored deletion requests',
      )
    }
    if (result === 'download-failed') {
      console.error('Product notice download failed')
    }
    useInboxStore.getState().reportDownloadFinished(result === 'download-failed')
    await appQueryClient.invalidateQueries({ queryKey: inboxKeys.all })
  } catch (syncError) {
    useInboxStore.getState().reportDownloadFinished(true)
    console.error('Product notice sync failed:', syncError)
  }
}
