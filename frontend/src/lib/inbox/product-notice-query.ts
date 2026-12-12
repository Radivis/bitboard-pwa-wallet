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

const KIND5_MAX_WAIT_MS = 8_000

export async function queryProductNoticeRelays(
  filter: ProductNoticeFilter,
): Promise<ProductNoticeQueryResult> {
  const relayUrls = [...PRODUCT_NOTICE_RELAY_URLS]
  let connectionFailures = 0
  const pool = new SimplePool()
  pool.onRelayConnectionFailure = () => {
    connectionFailures += 1
  }
  try {
    const events = await pool.querySync(relayUrls, filter, { maxWait: KIND5_MAX_WAIT_MS })
    if (connectionFailures >= relayUrls.length && events.length === 0) {
      return { status: 'failed' }
    }
    return { status: 'ok', events }
  } catch (queryError) {
    console.error('Product notice relay query failed:', queryError)
    return { status: 'failed' }
  } finally {
    pool.close(relayUrls)
  }
}
