import type { Remote } from 'comlink'
import type { LightningPayment, NwcTestConnectionResult } from '@/lib/lightning/lightning-backend-service'
import { trackLightningRpc } from '@/lib/lightning/lightning-rpc-inflight'
import type { LightningService } from '@/workers/lightning/api'
import { getReadyLightningWorker } from '@/workers/lightning/ready'

function runLightningRpc<T>(
  call: (worker: Remote<LightningService>) => Promise<T>,
): Promise<T> {
  return trackLightningRpc(
    (async () => {
      const worker = await getReadyLightningWorker()
      return call(worker)
    })(),
  )
}

export function getLightningConnectionBalance(params: {
  walletId: number
  connectionId: string
}): Promise<{ balanceSats: number }> {
  return runLightningRpc((worker) => worker.getBalance(params))
}

export function listLightningConnectionPayments(params: {
  walletId: number
  connectionId: string
}): Promise<LightningPayment[]> {
  return runLightningRpc((worker) => worker.listPayments(params))
}

export function createLightningInvoice(params: {
  walletId: number
  connectionId: string
  amountSats?: number
  memo?: string
  expiry?: number
}): Promise<{ bolt11: string; paymentHash: string }> {
  return runLightningRpc((worker) => worker.createInvoice(params))
}

export function payLightningInvoice(params: {
  walletId: number
  connectionId: string
  bolt11: string
  amountMsats?: number
}): Promise<{ preimage: string }> {
  return runLightningRpc((worker) => worker.payInvoice(params))
}

export function getLightningChainTipBlockHeight(params: {
  walletId: number
  connectionId: string
}): Promise<number> {
  return runLightningRpc((worker) => worker.getChainTipBlockHeight(params))
}

/** Tests a URI the user just pasted. The result does not include that URI. */
export function testLightningConnection(
  connectionString: string,
): Promise<NwcTestConnectionResult> {
  return runLightningRpc((worker) => worker.testConnection(connectionString))
}
