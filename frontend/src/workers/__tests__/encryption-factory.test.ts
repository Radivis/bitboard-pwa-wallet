import { describe, expect, it } from 'vitest'
import {
  ENCRYPTION_WORKER_CONSTRUCTOR,
  getEncryptionWorker,
} from '@/workers/encryption-factory'

describe('encryption worker constructor', () => {
  it('reads the constructor from the page, not from this module instance', () => {
    const slot = globalThis as typeof globalThis & {
      [ENCRYPTION_WORKER_CONSTRUCTOR]?: () => Worker
    }
    slot[ENCRYPTION_WORKER_CONSTRUCTOR] = () => {
      throw new Error('page-registered constructor')
    }
    try {
      expect(() => getEncryptionWorker()).toThrow('page-registered constructor')
    } finally {
      delete slot[ENCRYPTION_WORKER_CONSTRUCTOR]
    }
  })
})
