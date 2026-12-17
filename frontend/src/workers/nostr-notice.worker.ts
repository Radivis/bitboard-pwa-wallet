import { expose } from 'comlink'
import {
  queryProductNoticeRelays,
  type NostrNoticeWorkerApi,
} from '@/lib/inbox/product-notice-query'

const nostrNoticeWorker: NostrNoticeWorkerApi = {
  queryProductNoticeRelays,
}

expose(nostrNoticeWorker)
