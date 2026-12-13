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
    syncProductNotices: vi.fn(async () => 'synced' as const),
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

describe('requestProductNoticeSync', () => {
  beforeEach(() => {
    hydrationGate.announcementsEnabled = false
    hydrationGate.securityNoticesEnabled = true
    hydrationGate.syncProductNotices.mockClear()
    hydrationGate.withNostrNoticeQuery.mockClear()
    hydrationGate.arm()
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
  })
})
