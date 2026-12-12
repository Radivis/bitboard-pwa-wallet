import { verifyEvent } from 'nostr-tools'
import { appQueryClient } from '@/lib/shared/app-query-client'
import { ensureSchemaAndDataMigrated, getDatabase } from '@/db/database'
import { inboxKeys } from '@/db/query-keys'
import { queryProductNoticeRelays } from '@/lib/inbox/product-notice-query'
import { syncProductNotices } from '@/lib/inbox/sync-product-notices'
import { useFeatureStore } from '@/stores/featureStore'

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
    await ensureSchemaAndDataMigrated()
    const result = await syncProductNotices({
      walletDb: getDatabase(),
      announcementsEnabled: useFeatureStore.getState().isAnnouncementsEnabled,
      isDevBuild: import.meta.env.DEV,
      query: queryProductNoticeRelays,
      verifyEvent,
      receivedAt: new Date().toISOString(),
    })
    if (result === 'kind5-fetch-failed') {
      console.error('Product notice sync stopped before downloading notes: deletion fetch failed')
    }
    await appQueryClient.invalidateQueries({ queryKey: inboxKeys.notes })
  } catch (syncError) {
    console.error('Product notice sync failed:', syncError)
  }
}
