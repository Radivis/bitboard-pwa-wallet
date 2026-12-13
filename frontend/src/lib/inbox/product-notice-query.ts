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

/** How long each product-notice relay query waits, for kind-5 and for kind-1 pages. */
const PRODUCT_NOTICE_QUERY_MAX_WAIT_MS = 8_000

/**
 * Each relay is its own query. nostr-tools 2.23.3 shares one seen-id set across
 * the relays of a single `querySync`, and it records the id before checking the
 * signature. A bad-signature copy from one relay would then hide the genuine
 * event from the others. Merging after each query keeps the first verified copy.
 */
export async function queryProductNoticeRelays(
  filter: ProductNoticeFilter,
  relayUrls: readonly string[] = PRODUCT_NOTICE_RELAY_URLS,
): Promise<ProductNoticeQueryResult> {
  const queriedRelayUrls = [...relayUrls]
  let connectionFailures = 0
  const pool = new SimplePool()
  pool.onRelayConnectionFailure = () => {
    connectionFailures += 1
  }
  try {
    const pages = await Promise.all(
      queriedRelayUrls.map((relayUrl) => queryOneRelay(pool, relayUrl, filter)),
    )
    if (pages.every((page) => page == null)) return { status: 'failed' }
    const events = mergeEventsById(pages.flatMap((page) => page ?? []))
    const everyRelayFailed = connectionFailures >= queriedRelayUrls.length && events.length === 0
    if (everyRelayFailed) return { status: 'failed' }
    return { status: 'ok', events }
  } catch (queryError) {
    console.error('Product notice relay query failed:', queryError)
    return { status: 'failed' }
  } finally {
    pool.close(queriedRelayUrls)
  }
}

async function queryOneRelay(
  pool: SimplePool,
  relayUrl: string,
  filter: ProductNoticeFilter,
): Promise<Event[] | null> {
  try {
    return await pool.querySync([relayUrl], filter, { maxWait: PRODUCT_NOTICE_QUERY_MAX_WAIT_MS })
  } catch (queryError) {
    console.error('Product notice relay query failed:', queryError)
    return null
  }
}

function mergeEventsById(events: readonly Event[]): Event[] {
  const eventById = new Map<string, Event>()
  for (const event of events) {
    if (eventById.has(event.id)) continue
    eventById.set(event.id, event)
  }
  return [...eventById.values()]
}
