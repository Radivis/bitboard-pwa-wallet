import { create } from 'zustand'

/** What the latest product-notice download did this session. Not persisted. */
export type InboxDownloadStatus = 'idle' | 'checking' | 'downloaded' | 'failed'

/** Optimistic `read_at` until the saved row matches. Not persisted. */
export type InboxReadOverride = string | null

type StoredInboxReadAt = {
  event_id: string
  read_at: string | null
}

interface InboxState {
  downloadStatus: InboxDownloadStatus
  readOverrides: ReadonlyMap<string, InboxReadOverride>
  reportDownloadChecking: () => void
  reportDownloadFinished: (failed: boolean) => void
  stageReadOverride: (eventId: string, readAt: InboxReadOverride) => void
  dropReadOverride: (eventId: string) => void
  dropReadOverridesConfirmedBy: (notes: readonly StoredInboxReadAt[]) => void
}

export const useInboxStore = create<InboxState>((set, get) => ({
  downloadStatus: 'idle',
  readOverrides: new Map(),
  reportDownloadChecking: () => set({ downloadStatus: 'checking' }),
  /** `failed` means a requested kind-1 query did not succeed, or the sync threw. */
  reportDownloadFinished: (failed) => set({ downloadStatus: failed ? 'failed' : 'downloaded' }),
  stageReadOverride: (eventId, readAt) => {
    const nextOverrides = new Map(get().readOverrides)
    nextOverrides.set(eventId, readAt)
    set({ readOverrides: nextOverrides })
  },
  dropReadOverride: (eventId) => {
    const currentOverrides = get().readOverrides
    if (!currentOverrides.has(eventId)) return
    const nextOverrides = new Map(currentOverrides)
    nextOverrides.delete(eventId)
    set({ readOverrides: nextOverrides })
  },
  dropReadOverridesConfirmedBy: (notes) => {
    const currentOverrides = get().readOverrides
    if (currentOverrides.size === 0) return
    const nextOverrides = new Map(currentOverrides)
    let changed = false
    for (const note of notes) {
      if (!nextOverrides.has(note.event_id)) continue
      const override = nextOverrides.get(note.event_id) ?? null
      if (override !== note.read_at) continue
      nextOverrides.delete(note.event_id)
      changed = true
    }
    if (!changed) return
    set({ readOverrides: nextOverrides })
  },
}))
