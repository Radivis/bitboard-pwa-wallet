import type { ConnectedLightningWallet } from '@/lib/lightning/lightning-backend-service'
import type { LightningNetworkMode } from '@/lib/lightning/lightning-utils'
import { WALLET_DB_QUERY_KEY_ROOT } from '@/lib/wallet/wallet-query-key-root'

/** Per-connection NWC balance (wallet management, receive). */
export function lnWalletBalanceQueryKey(params: {
  connectionId: string
  walletId: number
  networkMode: LightningNetworkMode
}) {
  return [
    ...WALLET_DB_QUERY_KEY_ROOT,
    'lightning',
    'wallet-balance',
    params.connectionId,
    params.walletId,
    params.networkMode,
  ] as const
}

/** NWC chain tip vs Esplora tip for connection network plausibility checks. */
export function lnNwcNetworkPlausibilityQueryKey(
  wallet: Pick<ConnectedLightningWallet, 'id' | 'networkMode'> | null,
) {
  return [
    ...WALLET_DB_QUERY_KEY_ROOT,
    'lightning',
    'nwc-network-plausibility',
    wallet?.id,
    wallet?.networkMode,
  ] as const
}

/** Send-page connection picker balance (NWC live fetch). */
export function sendPageLnBalanceQueryKey(connectionId: string) {
  return [
    ...WALLET_DB_QUERY_KEY_ROOT,
    'lightning',
    'send-page-balance',
    connectionId,
  ] as const
}
