import { createCachedWasmLoader } from '@/lib/shared/load-cached-wasm-module'

export type BitboardBarkWasm = typeof import('@/wasm-pkg/bitcoin_codex_bark/bitcoin_codex_bark')

export const loadBitboardBarkWasm: () => Promise<BitboardBarkWasm> = createCachedWasmLoader(
  () => import('@/wasm-pkg/bitcoin_codex_bark/bitcoin_codex_bark'),
)
