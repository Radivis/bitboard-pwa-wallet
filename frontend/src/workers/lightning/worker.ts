import { wrap, type Remote } from 'comlink'
import { bindPeerPageEndpoint, pageServiceWithoutSecretsPort } from '@/workers/peer-page-endpoint'
import type { EncryptedWalletSecretsHost } from '@/lib/wallet/encrypted-wallet-secrets-host'
import type { SecretsChannelService } from '@/workers/secrets-channel-types'
import type { LightningService } from '@/workers/lightning/api'
import type { LightningE2eNwcMockHost } from '@/workers/lightning/e2e-mock-host'
import {
  createLightningSessionService,
  type LightningSessionDeps,
} from '@/workers/lightning/session'

const SECRETS_CHANNEL_NOT_READY_MESSAGE = 'Lightning worker secrets channel is not ready'

let secretsProxy: Remote<SecretsChannelService> | null = null
let encryptedWalletSecretsHost: Remote<EncryptedWalletSecretsHost> | EncryptedWalletSecretsHost | null =
  null
let e2eNwcMockHost: Remote<LightningE2eNwcMockHost> | LightningE2eNwcMockHost | null = null

function requireConnectedPort<T>(port: T | null): T {
  if (port == null) {
    throw new Error(SECRETS_CHANNEL_NOT_READY_MESSAGE)
  }
  return port
}

/** Getters, so a new secrets port or DB host reaches the one session below. */
const liveSessionDeps: LightningSessionDeps = {
  get secretsProxy() {
    return requireConnectedPort(secretsProxy)
  },
  get encryptedHost() {
    return requireConnectedPort(encryptedWalletSecretsHost)
  },
  get e2eMockHost() {
    return e2eNwcMockHost
  },
}

/** One session per worker lifetime. Lock terminates the worker, which drops its cache. */
const lightningSession = createLightningSessionService(liveSessionDeps)

export function installLightningSecretsPort(port: MessagePort): void {
  secretsProxy = wrap<SecretsChannelService>(port)
}

const lightningService: LightningService = {
  async setEncryptedWalletSecretsHost(host: EncryptedWalletSecretsHost): Promise<void> {
    encryptedWalletSecretsHost = host
  },

  async setE2eNwcMockHost(host: LightningE2eNwcMockHost): Promise<void> {
    e2eNwcMockHost = host
  },

  async ping(): Promise<boolean> {
    return true
  },

  ...lightningSession,
}

bindPeerPageEndpoint({
  pageService: pageServiceWithoutSecretsPort(lightningService),
  installSecretsPort: installLightningSecretsPort,
})
