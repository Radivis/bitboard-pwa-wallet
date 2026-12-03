import { expose, wrap, type Remote } from 'comlink'
import type { EncryptedWalletSecretsHost } from '@/lib/wallet/encrypted-wallet-secrets-host'
import type { SecretsChannelService } from '@/workers/secrets-channel-types'
import type { LightningService } from '@/workers/lightning/api'
import type { LightningE2eNwcMockHost } from '@/workers/lightning/e2e-mock-host'
import {
  createLightningSessionService,
  type LightningSessionDeps,
} from '@/workers/lightning/session'

let secretsProxy: Remote<SecretsChannelService> | null = null
let encryptedWalletSecretsHost: Remote<EncryptedWalletSecretsHost> | EncryptedWalletSecretsHost | null =
  null
let e2eNwcMockHost: Remote<LightningE2eNwcMockHost> | LightningE2eNwcMockHost | null = null

function requireSessionDeps(): LightningSessionDeps {
  if (secretsProxy == null || encryptedWalletSecretsHost == null) {
    throw new Error('Lightning worker secrets channel is not ready')
  }
  return {
    secretsProxy,
    encryptedHost: encryptedWalletSecretsHost,
    e2eMockHost: e2eNwcMockHost,
  }
}

function session() {
  return createLightningSessionService(requireSessionDeps())
}

const lightningService: LightningService = {
  async setSecretsPort(port: MessagePort): Promise<void> {
    secretsProxy = wrap<SecretsChannelService>(port)
  },

  async setEncryptedWalletSecretsHost(host: EncryptedWalletSecretsHost): Promise<void> {
    encryptedWalletSecretsHost = host
  },

  async setE2eNwcMockHost(host: LightningE2eNwcMockHost): Promise<void> {
    e2eNwcMockHost = host
  },

  async ping(): Promise<boolean> {
    return true
  },

  loadLightningConnections(walletId) {
    return session().loadLightningConnections(walletId)
  },

  addLightningConnection(params) {
    return session().addLightningConnection(params)
  },

  removeLightningConnection(params) {
    return session().removeLightningConnection(params)
  },

  renameLightningConnection(params) {
    return session().renameLightningConnection(params)
  },

  applyNwcSnapshotPatches(params) {
    return session().applyNwcSnapshotPatches(params)
  },

  readNwcSnapshots(walletId) {
    return session().readNwcSnapshots(walletId)
  },

  readNwcSnapshot(params) {
    return session().readNwcSnapshot(params)
  },

  getBalance(params) {
    return session().getBalance(params)
  },

  listPayments(params) {
    return session().listPayments(params)
  },

  createInvoice(params) {
    return session().createInvoice(params)
  },

  payInvoice(params) {
    return session().payInvoice(params)
  },

  getChainTipBlockHeight(params) {
    return session().getChainTipBlockHeight(params)
  },

  testConnection(connectionString) {
    return session().testConnection(connectionString)
  },
}

expose(lightningService)
