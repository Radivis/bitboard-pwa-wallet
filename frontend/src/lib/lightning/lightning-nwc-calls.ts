import type { LightningPayment, NwcTestConnectionResult } from '@/lib/lightning/lightning-backend-service'
import { ensureLightningWorkerReady } from '@/workers/lightning/ready'
import { getLightningWorker } from '@/workers/lightning/factory'

async function lightningWorker() {
  await ensureLightningWorkerReady()
  return getLightningWorker()
}

export async function getLightningConnectionBalance(params: {
  walletId: number
  connectionId: string
}): Promise<{ balanceSats: number }> {
  const worker = await lightningWorker()
  return worker.getBalance(params)
}

export async function listLightningConnectionPayments(params: {
  walletId: number
  connectionId: string
}): Promise<LightningPayment[]> {
  const worker = await lightningWorker()
  return worker.listPayments(params)
}

export async function createLightningInvoice(params: {
  walletId: number
  connectionId: string
  amountSats?: number
  memo?: string
  expiry?: number
}): Promise<{ bolt11: string; paymentHash: string }> {
  const worker = await lightningWorker()
  return worker.createInvoice(params)
}

export async function payLightningInvoice(params: {
  walletId: number
  connectionId: string
  bolt11: string
  amountMsats?: number
}): Promise<{ preimage: string }> {
  const worker = await lightningWorker()
  return worker.payInvoice(params)
}

export async function getLightningChainTipBlockHeight(params: {
  walletId: number
  connectionId: string
}): Promise<number> {
  const worker = await lightningWorker()
  return worker.getChainTipBlockHeight(params)
}

/** Tests a URI the user just pasted. The result does not include that URI. */
export async function testLightningConnection(
  connectionString: string,
): Promise<NwcTestConnectionResult> {
  const worker = await lightningWorker()
  return worker.testConnection(connectionString)
}
