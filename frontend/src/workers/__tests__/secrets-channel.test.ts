import { describe, it, expect, beforeEach, vi } from 'vitest'

const whenCryptoWorkerReady = vi.fn<() => Promise<void>>()
const whenArkadeWorkerReady = vi.fn<() => Promise<void>>()
const getArkadeWorkerIfExists = vi.fn()

vi.mock('../crypto-factory', () => ({
  whenCryptoWorkerReady: () => whenCryptoWorkerReady(),
}))

vi.mock('../arkade-factory', () => ({
  getArkadeWorkerIfExists: () => getArkadeWorkerIfExists(),
  whenArkadeWorkerReady: () => whenArkadeWorkerReady(),
}))

vi.mock('../bark-factory', () => ({
  getBarkWorkerIfExists: () => null,
}))

vi.mock('../lightning/factory', () => ({
  getLightningWorkerIfExists: () => null,
}))

describe('secrets-channel', () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    whenCryptoWorkerReady.mockResolvedValue(undefined)
    whenArkadeWorkerReady.mockResolvedValue(undefined)
    getArkadeWorkerIfExists.mockReturnValue({ ping: async () => true })
    const { resetSecretsChannel } = await import('../secrets-channel')
    resetSecretsChannel()
  })

  it('ensureSecretsChannel retries after first setup failure', async () => {
    whenCryptoWorkerReady.mockRejectedValueOnce(new Error('port setup failed'))

    const { ensureSecretsChannel } = await import('../secrets-channel')

    await expect(ensureSecretsChannel()).rejects.toThrow('port setup failed')

    await expect(ensureSecretsChannel()).resolves.toBeUndefined()
  })

  it('recovers after a setup failure and stays ready after successful retry', async () => {
    whenCryptoWorkerReady.mockRejectedValueOnce(new Error('port setup failed once'))

    const { ensureSecretsChannel } = await import('../secrets-channel')

    await expect(ensureSecretsChannel()).rejects.toThrow(
      'Failed to establish secrets channel: port setup failed once',
    )
    await expect(ensureSecretsChannel()).resolves.toBeUndefined()
    await expect(ensureSecretsChannel()).resolves.toBeUndefined()

    expect(whenCryptoWorkerReady).toHaveBeenCalledTimes(2)
    expect(whenArkadeWorkerReady).toHaveBeenCalledTimes(1)
  })

  it('ensureSecretsChannel waits for the arkade worker when it exists', async () => {
    const { ensureSecretsChannel } = await import('../secrets-channel')

    await ensureSecretsChannel()

    expect(whenCryptoWorkerReady).toHaveBeenCalledTimes(1)
    expect(whenArkadeWorkerReady).toHaveBeenCalledTimes(1)
  })

  it('ensureSecretsChannel throws contextual setup error', async () => {
    whenCryptoWorkerReady.mockRejectedValueOnce(new Error('port setup failed'))

    const { ensureSecretsChannel } = await import('../secrets-channel')

    await expect(ensureSecretsChannel()).rejects.toThrow(
      'Failed to establish secrets channel: port setup failed',
    )
  })
})
