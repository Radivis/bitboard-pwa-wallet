import {
  abandonInFlightOnchainSync,
  getOnchainSyncLifecycleSnapshot,
  isOnchainSyncInFlight,
} from '@/lib/wallet/lifecycle/onchain-sync-lifecycle-orchestrator'

/**
 * A public Esplora scan occupies the crypto worker until every request returns.
 * Exporting the changeset on that worker waits behind the scan, so network
 * buttons stay disabled for as long as the indexer takes.
 *
 * Drop the scan instead. The last persisted changeset stays; the scan's
 * unsaved chain data is discarded with the worker.
 *
 * @returns true when a scan was in progress and the outgoing export must be skipped
 */
export async function discardInFlightOnchainScanBeforeDescriptorSwitch(): Promise<boolean> {
  const scanOccupiesCryptoWorker =
    getOnchainSyncLifecycleSnapshot().syncPhase === 'syncing' ||
    isOnchainSyncInFlight()
  if (!scanOccupiesCryptoWorker) return false
  await abandonInFlightOnchainSync()
  return true
}
