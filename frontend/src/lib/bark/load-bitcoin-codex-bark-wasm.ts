import { createCachedWasmLoader } from '@/lib/shared/load-cached-wasm-module'

export type BitcoinCodexBarkWasm = typeof import('@/wasm-pkg/bitcoin_codex_bark/bitcoin_codex_bark')

export const loadBitcoinCodexBarkWasm: () => Promise<BitcoinCodexBarkWasm> = createCachedWasmLoader(
  () => import('@/wasm-pkg/bitcoin_codex_bark/bitcoin_codex_bark'),
)
