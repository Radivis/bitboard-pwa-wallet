import { registerEncryptionWorkerConstructor } from '@/workers/encryption-factory'

registerEncryptionWorkerConstructor(
  () =>
    new Worker(new URL('./encryption.worker.ts', import.meta.url), {
      type: 'module',
    }),
)
