import { createCachedWasmLoader } from '@/lib/shared/load-cached-wasm-module'

export type BitcoinCodexArkadeWasm = typeof import('@/wasm-pkg/bitcoin_codex_arkade/bitcoin_codex_arkade')

export const loadBitcoinCodexArkadeWasm: () => Promise<BitcoinCodexArkadeWasm> = createCachedWasmLoader(
  () => import('@/wasm-pkg/bitcoin_codex_arkade/bitcoin_codex_arkade'),
)
