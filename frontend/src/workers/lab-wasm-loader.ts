let labWasmModule: typeof import('@/wasm-pkg/bitcoin_codex_crypto') | null = null

export async function getWasm(): Promise<typeof import('@/wasm-pkg/bitcoin_codex_crypto')> {
  if (!labWasmModule) {
    labWasmModule = await import('@/wasm-pkg/bitcoin_codex_crypto')
  }
  return labWasmModule
}
