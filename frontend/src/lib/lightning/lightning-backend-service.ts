import { MAX_NWC_CONNECTION_STRING_LENGTH } from '@/lib/lightning/lightning-input-limits'
import type { LightningNetworkMode } from '@/lib/lightning/lightning-utils'

export type LightningPaymentDirection = 'incoming' | 'outgoing'

export interface LightningPayment {
  paymentHash: string
  isPending: boolean
  /** Absolute amount in satoshis (incoming or outgoing). */
  amountSats: number
  memo: string
  timestamp: number
  bolt11: string
  direction: LightningPaymentDirection
  /** Fee component in sats when reported by NWC (millisatoshis floored). */
  feesPaidSats: number
}

/** Outgoing LN wallet debit: invoice/payment amount plus fees. */
export function getLnOutgoingTotalInclFeeSats(
  payment: Pick<LightningPayment, 'amountSats' | 'feesPaidSats'>,
): number {
  return payment.amountSats + payment.feesPaidSats
}

export interface LightningBackendService {
  getBalance(): Promise<{ balanceSats: number }>
  /** Omit `amountSats` (or leave unset) for an amountless BOLT11; payer supplies amount when paying. */
  createInvoice(params: {
    amountSats?: number
    memo?: string
    expiry?: number
  }): Promise<{ bolt11: string; paymentHash: string }>
  /**
   * Pay a BOLT11 invoice. For **amountless** invoices (0 sats in the PR), NIP-47 requires
   * `amount` in millisatoshis so the NWC wallet knows how much to send.
   *
   * NIP-47 `pay_invoice` returns a **payment preimage** (not the payment hash); we expose it
   * as `preimage` for accuracy.
   */
  payInvoice(
    bolt11: string,
    options?: { amountMsats?: number },
  ): Promise<{ preimage: string }>
  listPayments(): Promise<LightningPayment[]>
  testConnection(): Promise<NwcTestConnectionResult>
  /** NWC `get_info` block height, using this connection's client. */
  getChainTipBlockHeight(): Promise<number>
  /** Closes this connection's relay sockets. */
  close(): void
}

/** Result of probing an NWC wallet; on success includes chain from `get_info.network`. */
export type NwcTestConnectionResult =
  | {
      ok: true
      walletName: string
      /** Present when the backend exposes a chain tip (NWC `get_info`). */
      nwcBlockHeight?: number
      lightningNetworkMode: LightningNetworkMode
    }
  | { ok: false; error: string }

export type LightningWalletType = 'nwc'

/** In-memory NWC connection. The connection secret stays in the lightning worker. */
export interface NwcConnectionConfig {
  type: 'nwc'
}

export type LightningConnectionConfig = NwcConnectionConfig

export interface ConnectedLightningWallet {
  id: string
  walletId: number
  label: string
  /** Lightning network this NWC connection is for (must match app network mode for LN send/receive). */
  networkMode: LightningNetworkMode
  config: LightningConnectionConfig
  createdAt: string
}

const NWC_CONNECTION_STRING_PREFIX = 'nostr+walletconnect://'

export function isValidNwcConnectionString(value: string): boolean {
  const trimmedConnectionString = value.trim()
  return (
    trimmedConnectionString.startsWith(NWC_CONNECTION_STRING_PREFIX) &&
    trimmedConnectionString.length <= MAX_NWC_CONNECTION_STRING_LENGTH
  )
}
