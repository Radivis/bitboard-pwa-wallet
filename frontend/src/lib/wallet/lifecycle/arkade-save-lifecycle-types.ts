import type { NetworkMode } from '@/stores/walletStore'
import type { SaveLifecyclePhase } from '@/lib/wallet/lifecycle/rail-lifecycle-types'
import type { ArkadeRailScope } from '@/lib/wallet/lifecycle/arkade-rail-types'

export type ArkadeSaveLifecycleSnapshot = {
  savePhase: SaveLifecyclePhase
  errorMessage: string | null
  railScope: ArkadeRailScope | null
}

export type ArkadeSaveParams = {
  walletId: number
  networkMode: NetworkMode
  arkadeAccountId: string
  /**
   * Captured when the sync started. Teardown aborts the worker call.
   * The save stays tracked until that call's secrets write has finished.
   */
  teardownSignal?: AbortSignal
}
