import type { Remote } from 'comlink'
import { rejectPendingLightningWorkerCalls } from '@/lib/lightning/lightning-rpc-inflight'
import type { LightningService } from '@/workers/lightning/api'
import { resetLightningE2eMockHost } from '@/workers/lightning/e2e-mock-channel'
import { resetLightningPersistenceChannel } from '@/workers/lightning/persistence-channel'
import { resetLightningWorkerSecretsChannel } from '@/workers/secrets-channel'
import { createRailWorkerController } from '@/workers/rail-worker-controller'

const lightningWorker = createRailWorkerController<LightningService>({
  logPrefix: 'lightning-factory',
  workerName: 'Lightning',
  createWorker: () =>
    new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }),
  onTerminate: () => {
    rejectPendingLightningWorkerCalls()
    resetLightningPersistenceChannel()
    resetLightningE2eMockHost()
    resetLightningWorkerSecretsChannel()
  },
})

export function getLightningWorkerIfExists(): Remote<LightningService> | null {
  return lightningWorker.getIfExists()
}

export function getLightningWorker(): Remote<LightningService> {
  return lightningWorker.get()
}

export function terminateLightningWorker(): void {
  lightningWorker.terminate()
}
