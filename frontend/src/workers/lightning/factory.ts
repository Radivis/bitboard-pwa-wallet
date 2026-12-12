import type { Remote } from 'comlink'
import { rejectPendingLightningWorkerCalls } from '@/lib/lightning/lightning-rpc-inflight'
import type { LightningService } from '@/workers/lightning/api'
import { createHostedPeerConnection } from '@/workers/hosted-peer-connection'
import { resetLightningE2eMockHost } from '@/workers/lightning/e2e-mock-channel'
import { resetLightningPersistenceChannel } from '@/workers/lightning/persistence-channel'
import { resetLightningWorkerSecretsChannel } from '@/workers/secrets-channel'
import { createRailWorkerController } from '@/workers/rail-worker-controller'

const lightningWorker = createRailWorkerController<LightningService>({
  logPrefix: 'lightning-factory',
  workerName: 'Lightning',
  createConnection: (callbacks) =>
    createHostedPeerConnection<LightningService>('lightning', callbacks),
  onTerminate: () => {
    rejectPendingLightningWorkerCalls()
    resetLightningPersistenceChannel()
    resetLightningE2eMockHost()
    resetLightningWorkerSecretsChannel()
  },
})

export function whenLightningWorkerReady(): Promise<void> {
  return lightningWorker.whenReady()
}

export function getLightningWorkerIfExists(): Remote<LightningService> | null {
  return lightningWorker.getIfExists()
}

export function getLightningWorker(): Remote<LightningService> {
  return lightningWorker.get()
}

export function terminateLightningWorker(): void {
  lightningWorker.terminate()
}
