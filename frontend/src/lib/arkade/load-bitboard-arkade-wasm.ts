import { createCachedWasmLoader } from '@/lib/shared/load-cached-wasm-module'

export type BitboardArkadeWasm = typeof import('@/wasm-pkg/bitcoin_codex_arkade/bitcoin_codex_arkade')

export const loadBitboardArkadeWasm: () => Promise<BitboardArkadeWasm> = createCachedWasmLoader(
  () => import('@/wasm-pkg/bitcoin_codex_arkade/bitcoin_codex_arkade'),
)
