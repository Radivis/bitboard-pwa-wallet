import { create } from 'zustand'

/** What the latest product-notice download did this session. Not persisted. */
export type InboxDownloadStatus = 'idle' | 'checking' | 'downloaded' | 'failed'

interface InboxState {
  downloadStatus: InboxDownloadStatus
  reportDownloadChecking: () => void
  reportDownloadFinished: (failed: boolean) => void
}

export const useInboxStore = create<InboxState>((set) => ({
  downloadStatus: 'idle',
  reportDownloadChecking: () => set({ downloadStatus: 'checking' }),
  /** `failed` means a requested kind-1 query did not succeed, or the sync threw. */
  reportDownloadFinished: (failed) => set({ downloadStatus: failed ? 'failed' : 'downloaded' }),
}))
