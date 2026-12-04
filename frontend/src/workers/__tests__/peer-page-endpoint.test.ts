import { afterEach, describe, expect, it, vi } from 'vitest'

const exposedOnPage = vi.hoisted(() => ({ services: [] as object[] }))

vi.mock('comlink', () => ({
  expose: (service: object) => {
    exposedOnPage.services.push(service)
  },
}))

import { bindPeerPageEndpoint } from '@/workers/peer-page-endpoint'

describe('bindPeerPageEndpoint on the page', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    exposedOnPage.services.length = 0
  })

  it('refuses to expose on the page outside Vitest', () => {
    vi.stubEnv('MODE', 'production')
    const pageService = { ping: async () => true }

    expect(() =>
      bindPeerPageEndpoint({ pageService, installSecretsPort: () => {} }),
    ).toThrow('Rail worker modules run only inside a worker')
    expect(exposedOnPage.services).toEqual([])
  })
})
