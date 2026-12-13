import { beforeEach, describe, expect, it, vi } from 'vitest'

const hydrationGate = vi.hoisted(() => {
  let resolveHydration: () => void = () => undefined
  return {
    announcementsEnabled: false,
    securityNoticesEnabled: true,
    hydration: Promise.resolve(),
    arm() {
      this.hydration = new Promise<void>((resolve) => {
        resolveHydration = resolve
      })
    },
    finish() {
      resolveHydration()
    },
    syncProductNotices: vi.fn(
      async () => 'synced' as 'synced' | 'kind5-fetch-failed' | 'download-failed',
    ),
    withNostrNoticeQuery: vi.fn(
      (run: (query: () => Promise<unknown>) => Promise<unknown>) =>
        run(async () => ({ status: 'ok', events: [] })),
    ),
  }
})

vi.mock('@/lib/settings/persisted-store-hydration', () => ({
  waitForPersistedStoreHydration: () => hydrationGate.hydration,
}))

vi.mock('@/lib/inbox/sync-product-notices', () => ({
  syncProductNotices: (params: { announcementsEnabled: boolean }) =>
    hydrationGate.syncProductNotices(params),
}))

vi.mock('@/workers/nostr-notice-worker-client', () => ({
  withNostrNoticeQuery: (run: (query: () => Promise<unknown>) => Promise<unknown>) =>
    hydrationGate.withNostrNoticeQuery(run),
}))

vi.mock('@/db/database', () => ({
  ensureSchemaAndDataMigrated: vi.fn(async () => undefined),
  getDatabase: () => ({}),
}))

vi.mock('@/stores/featureStore', () => ({
  useFeatureStore: {
    getState: () => ({
      isAnnouncementsEnabled: hydrationGate.announcementsEnabled,
      isSecurityNoticesEnabled: hydrationGate.securityNoticesEnabled,
    }),
  },
}))

import { requestProductNoticeSync } from '@/lib/inbox/request-product-notice-sync'
import { useInboxStore } from '@/stores/inboxStore'

describe('requestProductNoticeSync', () => {
  beforeEach(() => {
    hydrationGate.announcementsEnabled = false
    hydrationGate.securityNoticesEnabled = true
    hydrationGate.syncProductNotices.mockReset()
    hydrationGate.syncProductNotices.mockResolvedValue('synced')
    hydrationGate.withNostrNoticeQuery.mockClear()
    hydrationGate.arm()
    useInboxStore.setState({ downloadStatus: 'idle' })
  })

  it('reads the announcements switch after feature-store hydration', async () => {
    const syncPromise = requestProductNoticeSync()
    await Promise.resolve()

    expect(hydrationGate.syncProductNotices).not.toHaveBeenCalled()

    hydrationGate.announcementsEnabled = true
    hydrationGate.finish()
    await syncPromise

    expect(hydrationGate.syncProductNotices).toHaveBeenCalledWith(
      expect.objectContaining({ announcementsEnabled: true, securityNoticesEnabled: true }),
    )
  })

  it('does not open the nostr worker when both notice switches are off', async () => {
    hydrationGate.securityNoticesEnabled = false
    hydrationGate.announcementsEnabled = false
    const syncPromise = requestProductNoticeSync()
    hydrationGate.finish()
    await syncPromise

    expect(hydrationGate.withNostrNoticeQuery).not.toHaveBeenCalled()
    expect(hydrationGate.syncProductNotices).not.toHaveBeenCalled()
    expect(useInboxStore.getState().downloadStatus).toBe('idle')
  })

  it('records a failed download when kind-1 notes cannot be fetched', async () => {
    hydrationGate.syncProductNotices.mockResolvedValue('download-failed')
    const syncPromise = requestProductNoticeSync()
    hydrationGate.finish()
    await syncPromise

    expect(useInboxStore.getState().downloadStatus).toBe('failed')
  })

  it('records a failed download when the sync throws', async () => {
    hydrationGate.syncProductNotices.mockRejectedValue(new Error('relay down'))
    const syncPromise = requestProductNoticeSync()
    hydrationGate.finish()
    await syncPromise

    expect(useInboxStore.getState().downloadStatus).toBe('failed')
  })

  it('records a finished download when notes are fetched', async () => {
    const syncPromise = requestProductNoticeSync()
    hydrationGate.finish()
    await syncPromise

    expect(useInboxStore.getState().downloadStatus).toBe('downloaded')
  })
})
