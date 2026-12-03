import type { LightningPayment, NwcTestConnectionResult } from '@/lib/lightning/lightning-backend-service'
import { trackLightningPayment } from '@/lib/lightning/lightning-rpc-inflight'
import { callReadyLightningWorker } from '@/workers/lightning/ready'

export function getLightningConnectionBalance(params: {
  walletId: number
  connectionId: string
}): Promise<{ balanceSats: number }> {
  return callReadyLightningWorker((worker) => worker.getBalance(params))
}

export function listLightningConnectionPayments(params: {
  walletId: number
  connectionId: string
}): Promise<LightningPayment[]> {
  return callReadyLightningWorker((worker) => worker.listPayments(params))
}

export function createLightningInvoice(params: {
  walletId: number
  connectionId: string
  amountSats?: number
  memo?: string
  expiry?: number
}): Promise<{ bolt11: string; paymentHash: string }> {
  return callReadyLightningWorker((worker) => worker.createInvoice(params))
}

/** Lock waits for this call, because the hub may pay after the request leaves the device. */
export function payLightningInvoice(params: {
  walletId: number
  connectionId: string
  bolt11: string
  amountMsats?: number
}): Promise<{ preimage: string }> {
  return trackLightningPayment(callReadyLightningWorker((worker) => worker.payInvoice(params)))
}

export function getLightningChainTipBlockHeight(params: {
  walletId: number
  connectionId: string
}): Promise<number> {
  return callReadyLightningWorker((worker) => worker.getChainTipBlockHeight(params))
}

/** Tests a URI the user just pasted. The result does not include that URI. */
export function testLightningConnection(
  connectionString: string,
): Promise<NwcTestConnectionResult> {
  return callReadyLightningWorker<NwcTestConnectionResult>((worker) =>
    worker.testConnection(connectionString),
  )
}
