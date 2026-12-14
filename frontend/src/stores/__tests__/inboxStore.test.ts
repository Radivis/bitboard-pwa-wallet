import { beforeEach, describe, expect, it } from 'vitest'
import { useInboxStore } from '@/stores/inboxStore'

describe('inboxStore read overrides', () => {
  beforeEach(() => {
    useInboxStore.setState({ downloadStatus: 'idle', readOverrides: new Map() })
  })

  it('drops an override once the saved row matches it', () => {
    const savedReadAt = '2026-12-14T09:00:00.000Z'
    useInboxStore.getState().stageReadOverride('saved', savedReadAt)
    useInboxStore.getState().stageReadOverride('still-unread', null)
    useInboxStore.getState().dropReadOverridesConfirmedBy([
      { event_id: 'saved', read_at: savedReadAt },
      { event_id: 'still-unread', read_at: '2026-12-14T08:00:00.000Z' },
    ])

    const overrides = useInboxStore.getState().readOverrides
    expect(overrides.has('saved')).toBe(false)
    expect(overrides.get('still-unread')).toBeNull()
  })
})
