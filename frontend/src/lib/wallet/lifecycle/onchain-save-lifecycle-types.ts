import type { AddressType, NetworkMode } from '@/stores/walletStore'
import type { SaveLifecyclePhase } from '@/lib/wallet/lifecycle/rail-lifecycle-types'
import type { OnchainRailDescriptorScope } from '@/lib/wallet/lifecycle/onchain-rail-types'
import type { BitcoinNetwork } from '@/workers/crypto-types'

export type OnchainSaveLifecycleSnapshot = {
  savePhase: SaveLifecyclePhase
  errorMessage: string | null
  descriptorScope: OnchainRailDescriptorScope | null
}

export type OnchainSaveParams = {
  walletId: number
  networkMode: NetworkMode
  addressType: AddressType
  accountId: number
  markFullScanDone?: boolean
  descriptorWalletCoordinates?: {
    network: BitcoinNetwork
    addressType: AddressType
    accountId: number
  }
  /**
   * Persist the WASM changeset under this descriptor only.
   * Used when a superseded network switch must wrap that network up without
   * recording an Esplora sync that did not happen.
   */
  persistChangesetOnly?: boolean
  /**
   * When true, skip export and the descriptor write.
   * A wallet replacement sets this so a finished scan cannot store the new
   * WASM wallet under the descriptor it was scanning.
   */
  shouldSkipPersist?: () => boolean
  /**
   * Captured when this sync started. Teardown aborts the changeset export so a
   * stuck export leaves the writer lock. A descriptor write that has started
   * is not aborted; the save keeps the lock until that write settles.
   */
  teardownSignal?: AbortSignal
}
