import { wrap } from 'comlink'
import type { NostrNoticeWorkerApi, ProductNoticeQuery } from '@/lib/inbox/product-notice-query'

/** Runs `run` against one Nostr worker, then stops that worker. */
export async function withNostrNoticeQuery<T>(
  run: (query: ProductNoticeQuery) => Promise<T>,
): Promise<T> {
  const worker = new Worker(new URL('./nostr-notice.worker.ts', import.meta.url), {
    type: 'module',
  })
  const workerApi = wrap<NostrNoticeWorkerApi>(worker)
  try {
    return await run((filter) => workerApi.queryProductNoticeRelays(filter))
  } finally {
    worker.terminate()
  }
}
