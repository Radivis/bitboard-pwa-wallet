import type { Remote } from 'comlink'
import type { CryptoService } from './crypto-api'
import { createHostedPeerConnection } from '@/workers/hosted-peer-connection'
import {
  createRailWorkerController,
  type RailWorkerHealthStatus,
} from '@/workers/rail-worker-controller'

export type WorkerHealthStatus = RailWorkerHealthStatus

const cryptoWorker = createRailWorkerController<CryptoService>({
  logPrefix: 'crypto-factory',
  workerName: 'Crypto',
  createConnection: (callbacks) => createHostedPeerConnection<CryptoService>('crypto', callbacks),
})

export function waitForCryptoWorkerHealthy(): Promise<void> {
  return cryptoWorker.waitUntilHealthy()
}

export function whenCryptoWorkerReady(): Promise<void> {
  return cryptoWorker.whenReady()
}

export function getCryptoWorker(): Remote<CryptoService> {
  return cryptoWorker.get()
}

export function terminateCryptoWorker(): void {
  cryptoWorker.terminate()
}

export function getWorkerHealthStatus(): {
  status: WorkerHealthStatus
  lastError: string | null
} {
  return cryptoWorker.getHealthStatus()
}

export function onWorkerHealthChange(
  listener: (status: WorkerHealthStatus, error: string | null) => void,
): () => void {
  return cryptoWorker.onHealthChange(listener)
}
