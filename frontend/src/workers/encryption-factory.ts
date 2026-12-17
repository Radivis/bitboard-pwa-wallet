import { wrap, type Remote } from 'comlink'
import type { EncryptionService } from './encryption-api'

type EncryptionWorkerConstructor = () => Worker

/**
 * Vite's dev server treats `/src/workers/encryption-factory` and
 * `/src/workers/encryption-factory.ts` as two module instances. The page bootstrap
 * registers on one of them. E2E probes import the other. The constructor has to live
 * on the page, not in one module's closure.
 * Only the constructor is shared. Each module instance still starts its own encryption
 * worker, so an e2e probe talks to a second worker that has no secrets session.
 */
export const ENCRYPTION_WORKER_CONSTRUCTOR = Symbol.for(
  'bitcoin-codex.encryptionWorkerConstructor',
)

type EncryptionWorkerConstructorSlot = typeof globalThis & {
  [ENCRYPTION_WORKER_CONSTRUCTOR]?: EncryptionWorkerConstructor
}

let worker: Worker | null = null
let proxy: Remote<EncryptionService> | null = null

function encryptionWorkerConstructorSlot(): EncryptionWorkerConstructorSlot {
  return globalThis as EncryptionWorkerConstructorSlot
}

/**
 * Registers the function that constructs the encryption worker.
 *
 * The constructor lives in `encryption-worker-bootstrap.ts`, which only the page loads.
 * This module is on the Arkade and Lightning worker import graphs (database and lifecycle
 * code). Constructing the encryption worker from this file would be a cycle: the
 * encryption worker spawns those workers, and Vite rejects circular worker imports.
 */
export function registerEncryptionWorkerConstructor(
  constructor: EncryptionWorkerConstructor,
): void {
  encryptionWorkerConstructorSlot()[ENCRYPTION_WORKER_CONSTRUCTOR] = constructor
}

export function getEncryptionWorker(): Remote<EncryptionService> {
  if (!worker || !proxy) {
    const createEncryptionWorker =
      encryptionWorkerConstructorSlot()[ENCRYPTION_WORKER_CONSTRUCTOR]
    if (createEncryptionWorker == null) {
      throw new Error('Encryption worker constructor is not registered')
    }
    worker = createEncryptionWorker()
    proxy = wrap<EncryptionService>(worker)
  }
  return proxy
}
