import { getArkadeWorker, getArkadeWorkerIfExists } from '@/workers/arkade-factory'
import type { EncryptedBlobForDb } from '@/workers/crypto-api'
import type { ArkadeSupportedNetworkMode } from '@/lib/arkade/arkade-endpoints'
import type { ArkadeAccountSummary } from '@/lib/arkade/arkade-payload-merge'
import {
  ensureArkadeEncryptedSecretsHost,
} from '@/workers/arkade-persistence-channel'
import { ensureArkadeWorkerSecretsChannel, ensureSecretsChannel } from '@/workers/secrets-channel'

async function ensureArkadeEncryptedPersistenceReady(): Promise<void> {
  await ensureSecretsChannel()
  await ensureArkadeEncryptedSecretsHost()
  await ensureArkadeWorkerSecretsChannel()
}

export async function findActiveArkadeAccountSummary(params: {
  walletId: number
  networkMode: ArkadeSupportedNetworkMode
  encryptedPayload: EncryptedBlobForDb
}): Promise<ArkadeAccountSummary | undefined> {
  await ensureArkadeEncryptedPersistenceReady()
  return getArkadeWorker().findActiveAccountSummary(params)
}

export async function listArkadeAccountSummaries(params: {
  walletId: number
}): Promise<ArkadeAccountSummary[]> {
  await ensureArkadeEncryptedPersistenceReady()
  return getArkadeWorker().listAccountSummaries(params)
}

export async function ensureArkadeAccountEncrypted(params: {
  walletId: number
  networkMode: ArkadeSupportedNetworkMode
  arkadeAccountId: string
  operatorSignerPkHex: string
  operatorUrl: string
  delegatorUrl: string
  persistInitialSdkFromWasm?: boolean
}): Promise<ArkadeAccountSummary> {
  await ensureArkadeEncryptedPersistenceReady()
  return getArkadeWorker().ensureArkadeAccountEncrypted(params)
}

export async function saveLastSuccessfulOperatorSyncAtEncrypted(params: {
  walletId: number
  arkadeAccountId: string
  lastSuccessfulOperatorSyncAt: string
}): Promise<void> {
  // The sync that calls this already opened the session, so the secrets channel
  // is ready. Re-ensuring here calls getArkadeWorker() and would start a new
  // worker after teardown.
  const worker = getArkadeWorkerIfExists()
  if (worker == null) return
  await worker.updateOperatorSyncAtEncrypted(params)
}
