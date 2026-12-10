import { create } from 'zustand'
import { NETWORK_LABELS, type NetworkMode } from '@/stores/walletStore'

export type NetworkSwitchDashboardLoading = {
  networkMode: NetworkMode
  includeLayer2Rails: boolean
  signal: AbortSignal
}

type DashboardState = {
  networkSwitchLoading: NetworkSwitchDashboardLoading | null
  beginNetworkSwitchLoading: (
    signal: AbortSignal,
    networkMode: NetworkMode,
    includeLayer2Rails: boolean,
  ) => void
  endNetworkSwitchLoading: (signal: AbortSignal) => void
  clearAbortedNetworkSwitchLoading: () => void
}

export const useDashboardStore = create<DashboardState>((set, get) => ({
  networkSwitchLoading: null,
  beginNetworkSwitchLoading: (signal, networkMode, includeLayer2Rails) => {
    set({
      networkSwitchLoading: { signal, networkMode, includeLayer2Rails },
    })
  },
  endNetworkSwitchLoading: (signal) => {
    const current = get().networkSwitchLoading
    if (current?.signal !== signal || signal.aborted) return
    set({ networkSwitchLoading: null })
  },
  clearAbortedNetworkSwitchLoading: () => {
    if (get().networkSwitchLoading?.signal.aborted !== true) return
    set({ networkSwitchLoading: null })
  },
}))

export function networkSwitchDashboardLoadingMessage(networkMode: NetworkMode): string {
  return `Loading data for ${NETWORK_LABELS[networkMode]} network`
}
