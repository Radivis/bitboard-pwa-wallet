import { NWCClient } from '@getalby/sdk'
import { msatsAmountNumberFromSatsExact } from '@/lib/wallet/bitcoin-utils'
import { createNwcClient } from '@/lib/lightning/nwc-relay-url'
import {
  mapWireNwcBalanceToDomain,
  mapWireNwcMakeInvoiceToDomain,
  mapWireNwcTransactionToDomain,
  mapWireNwcWalletInfoBlockHeight,
  mapWireNwcWalletInfoToTestConnectionResult,
} from '@/lib/lightning/lightning-wire-mappers'
import type { WireNwcMakeInvoiceResult } from '@/lib/lightning/lightning-wire-types'
import type {
  LightningBackendService,
  NwcTestConnectionResult,
} from '@/lib/lightning/lightning-backend-service'

/** Connection string handed to NWCClient. This stays inside the lightning worker. */
export interface NwcBackendConnection {
  type: 'nwc'
  connectionString: string
}

/**
 * NWC `get_info` chain tip on a short-lived client.
 * Stored connections should use the session's cached backend instead, so polling
 * does not open a second relay socket.
 */
export async function fetchNwcChainTipBlockHeight(
  config: NwcBackendConnection,
): Promise<number> {
  if (config.type !== 'nwc') {
    throw new Error('Unsupported Lightning wallet type')
  }
  const backend = createBackendService(config)
  try {
    return await backend.getChainTipBlockHeight()
  } finally {
    backend.close()
  }
}

function satsToMsatsForNwcInvoice(sats: number): number {
  return msatsAmountNumberFromSatsExact(sats)
}

/**
 * NIP-47 `make_invoice.amount` in millisatoshis. Zero asks for an any-amount BOLT11
 * (the payer chooses the amount). `@getalby/sdk`'s public `makeInvoice` throws when
 * `amount` is omitted or zero, so amountless invoices go through `executeNip47Request`.
 */
const NIP47_AMOUNTLESS_INVOICE_MSATS = 0

const WALLET_REJECTED_AMOUNTLESS_INVOICE_SNIPPET = 'the amount must be at least 1 satoshi'

export const AMOUNTLESS_INVOICE_UNSUPPORTED_BY_WALLET_MESSAGE =
  'This Lightning wallet cannot create an amountless invoice. Enter an amount of at least 1 satoshi.'

type NwcClientWithExecute = {
  executeNip47Request: <TResult>(
    method: 'make_invoice',
    requestParams: Record<string, unknown>,
    resultValidator: (result: TResult) => boolean,
  ) => Promise<TResult>
}

function walletRejectedAmountlessInvoice(error: unknown): boolean {
  return (
    error instanceof Error &&
    error.message.toLowerCase().includes(WALLET_REJECTED_AMOUNTLESS_INVOICE_SNIPPET)
  )
}

function amountlessMakeInvoiceParams(
  params: { memo?: string; expiry?: number },
  amountMsats?: number,
): Record<string, unknown> {
  const nip47Params: Record<string, unknown> = {}
  if (amountMsats != null) {
    nip47Params.amount = amountMsats
  }
  if (params.memo != null && params.memo !== '') {
    nip47Params.description = params.memo
  }
  if (params.expiry != null) {
    nip47Params.expiry = params.expiry
  }
  return nip47Params
}

async function requestAmountlessNwcInvoice(
  client: NwcClientWithExecute,
  params: { memo?: string; expiry?: number },
  amountMsats?: number,
): Promise<{ bolt11: string; paymentHash: string }> {
  const nip47InvoiceResult = await client.executeNip47Request<WireNwcMakeInvoiceResult>(
    'make_invoice',
    amountlessMakeInvoiceParams(params, amountMsats),
    (makeInvoiceResult) => !!makeInvoiceResult.invoice,
  )
  return mapWireNwcMakeInvoiceToDomain(nip47InvoiceResult)
}

async function nwcCreateInvoice(
  client: NWCClient,
  params: { amountSats?: number; memo?: string; expiry?: number },
): Promise<{ bolt11: string; paymentHash: string }> {
  const fixedAmountSats = params.amountSats
  if (fixedAmountSats != null && fixedAmountSats >= 1) {
    const makeInvoiceResponse = await client.makeInvoice({
      amount: satsToMsatsForNwcInvoice(fixedAmountSats),
      description: params.memo,
      expiry: params.expiry,
    })
    return mapWireNwcMakeInvoiceToDomain(makeInvoiceResponse)
  }

  const nip47Client = client as unknown as NwcClientWithExecute
  try {
    return await requestAmountlessNwcInvoice(nip47Client, params)
  } catch (error) {
    if (!walletRejectedAmountlessInvoice(error)) {
      throw error
    }
  }

  try {
    return await requestAmountlessNwcInvoice(
      nip47Client,
      params,
      NIP47_AMOUNTLESS_INVOICE_MSATS,
    )
  } catch (error) {
    if (walletRejectedAmountlessInvoice(error)) {
      throw new Error(AMOUNTLESS_INVOICE_UNSUPPORTED_BY_WALLET_MESSAGE, { cause: error })
    }
    throw error
  }
}

function createNwcBackendService(config: NwcBackendConnection): LightningBackendService {
  const client = createNwcClient(config.connectionString)

  return {
    async getBalance() {
      const balanceResponse = await client.getBalance()
      return mapWireNwcBalanceToDomain(balanceResponse)
    },

    async createInvoice(params) {
      return nwcCreateInvoice(client, params)
    },

    async payInvoice(bolt11, options) {
      const payInvoiceResponse = await client.payInvoice({
        invoice: bolt11,
        ...(options?.amountMsats != null ? { amount: options.amountMsats } : {}),
      })
      return { preimage: payInvoiceResponse.preimage }
    },

    async listPayments() {
      const listTransactionsResponse = await client.listTransactions({})
      return listTransactionsResponse.transactions.map(mapWireNwcTransactionToDomain)
    },

    async testConnection(): Promise<NwcTestConnectionResult> {
      try {
        const nwcWalletInfo = await client.getInfo()
        return mapWireNwcWalletInfoToTestConnectionResult(nwcWalletInfo)
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error'
        return { ok: false, error: message }
      }
    },

    async getChainTipBlockHeight() {
      const info = await client.getInfo()
      return mapWireNwcWalletInfoBlockHeight(info)
    },

    close() {
      client.close()
    },
  }
}

export function createBackendService(config: NwcBackendConnection): LightningBackendService {
  switch (config.type) {
    case 'nwc':
      return createNwcBackendService(config)
    default:
      throw new Error(
        `Unsupported Lightning wallet type: ${(config as { type: string }).type}`,
      )
  }
}
