import { isBarkNetworkMode } from '@/lib/bark/bark-utils'
import type { LoadLifecyclePhase } from '@/lib/wallet/lifecycle/rail-lifecycle-types'
import type { NetworkMode } from '@/stores/walletStore'

export function isBarkDashboardBalanceVisible(params: {
  networkMode: NetworkMode
  isBarkEnabled: boolean
  loadPhase: LoadLifecyclePhase
}): boolean {
  return (
    params.isBarkEnabled &&
    isBarkNetworkMode(params.networkMode) &&
    params.loadPhase !== 'not-configured'
  )
}
