import type {
  ConnectedLightningWallet,
  LightningPayment,
  NwcTestConnectionResult,
} from '@/lib/lightning/lightning-backend-service'
import type { NwcSnapshotPatch } from '@/lib/lightning/lightning-wallet-snapshot-persistence'
import type { NwcConnectionSnapshot } from '@/lib/wallet/wallet-domain-types'
import type { LightningConnectionDraft } from '@/workers/lightning/payload'
import type { LightningE2eNwcMockHost } from '@/workers/lightning/e2e-mock-host'
import type { EncryptedWalletSecretsHost } from '@/lib/wallet/encrypted-wallet-secrets-host'
import type { RailWorkerService } from '@/workers/rail-worker-controller'

/** Lightning payload and NWC calls the page makes once the worker's ports are connected. */
export interface LightningSessionService {
  loadLightningConnections(walletId: number): Promise<ConnectedLightningWallet[]>
  addLightningConnection(params: {
    walletId: number
    connection: LightningConnectionDraft
  }): Promise<ConnectedLightningWallet[]>
  removeLightningConnection(params: {
    walletId: number
    connectionId: string
  }): Promise<ConnectedLightningWallet[]>
  renameLightningConnection(params: {
    walletId: number
    connectionId: string
    label: string
  }): Promise<ConnectedLightningWallet[]>
  applyNwcSnapshotPatches(params: {
    walletId: number
    patches: NwcSnapshotPatch[]
  }): Promise<void>
  readNwcSnapshots(walletId: number): Promise<Record<string, NwcConnectionSnapshot>>
  readNwcSnapshot(params: {
    walletId: number
    connectionId: string
  }): Promise<NwcConnectionSnapshot | null>
  getBalance(params: { walletId: number; connectionId: string }): Promise<{ balanceSats: number }>
  listPayments(params: { walletId: number; connectionId: string }): Promise<LightningPayment[]>
  createInvoice(params: {
    walletId: number
    connectionId: string
    amountSats?: number
    memo?: string
    expiry?: number
  }): Promise<{ bolt11: string; paymentHash: string }>
  payInvoice(params: {
    walletId: number
    connectionId: string
    bolt11: string
    amountMsats?: number
  }): Promise<{ preimage: string }>
  getChainTipBlockHeight(params: { walletId: number; connectionId: string }): Promise<number>
  testConnection(connectionString: string): Promise<NwcTestConnectionResult>
  /** Drops a deleted wallet's connection strings and closes its NWC clients. */
  forgetLightningWallet(walletId: number): Promise<void>
}

export interface LightningService extends RailWorkerService, LightningSessionService {
  setSecretsPort(port: MessagePort): Promise<void>
  setEncryptedWalletSecretsHost(host: EncryptedWalletSecretsHost): Promise<void>
  setE2eNwcMockHost(host: LightningE2eNwcMockHost): Promise<void>
}
