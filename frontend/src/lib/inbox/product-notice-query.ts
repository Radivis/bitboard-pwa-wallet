import type { Event } from 'nostr-tools'
import { SimplePool } from 'nostr-tools/pool'
import { PRODUCT_NOTICE_RELAY_URLS } from '@/lib/inbox/product-notice-constants'

export type ProductNoticeFilter = {
  kinds: number[]
  authors: string[]
  '#t'?: string[]
  limit?: number
  until?: number
}

export type ProductNoticeQueryResult =
  | { status: 'ok'; events: Event[] }
  | { status: 'failed' }

export type ProductNoticeQuery = (
  filter: ProductNoticeFilter,
) => Promise<ProductNoticeQueryResult>

/** How long the product-notice query waits, for kind-5 and for kind-1 pages. */
const PRODUCT_NOTICE_QUERY_MAX_WAIT_MS = 8_000

/**
 * One query across the relays. nostr-tools 2.26.1 records an event id only after
 * the signature check, so a bad-signature copy cannot hide the genuine event.
 */
export async function queryProductNoticeRelays(
  filter: ProductNoticeFilter,
  relayUrls: readonly string[] = PRODUCT_NOTICE_RELAY_URLS,
): Promise<ProductNoticeQueryResult> {
  const queriedRelayUrls = [...relayUrls]
  if (queriedRelayUrls.length === 0) return { status: 'failed' }

  let connectionFailures = 0
  const pool = new SimplePool()
  pool.onRelayConnectionFailure = () => {
    connectionFailures += 1
  }
  try {
    const events = await pool.querySync(queriedRelayUrls, filter, {
      maxWait: PRODUCT_NOTICE_QUERY_MAX_WAIT_MS,
    })
    const everyRelayFailedToConnect =
      connectionFailures >= queriedRelayUrls.length && events.length === 0
    if (everyRelayFailedToConnect) return { status: 'failed' }
    return { status: 'ok', events }
  } catch (queryError) {
    console.error('Product notice relay query failed:', queryError)
    return { status: 'failed' }
  } finally {
    pool.close(queriedRelayUrls)
  }
}
