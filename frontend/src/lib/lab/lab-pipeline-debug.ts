/**
 * Lab pipeline debugging (dev-only). Optional console logging for tracing lab operations
 * (mining, persistence, TanStack Query) without changing app behaviour.
 *
 * Work is serialized by `runLabOp` in lab-coordinator; these helpers only emit
 * `[lab-pipeline]` lines when enabled.
 *
 * Enable one of:
 *   - URL: `?labDebug=1` on first navigation
 *   - Console: `localStorage.setItem('bitcoin-codex_lab_debug', '1'); location.reload()`
 *
 * Reproduce the issue (e.g. mine in lab), then filter DevTools by `[lab-pipeline]`.
 * Expect utxoCount / totalSats after each step without overlapping mutations.
 *
 * Playwright: `await enableLabPipelineDebug(page)` — `tests/e2e/helpers/lab-debug.ts`.
 *
 * Reading logs (time order):
 *   - mineBlocks:workerReturned totalSats ≈ 312_500_000 × blocks mined → WASM + worker OK
 *   - Worker OK but UI shows 0 → query cache; check setLabChainStateCache
 *   - workerReturned totalSats 0 → WASM/coinbase; run manual check below
 *   - loadFromDb after mine with empty utxos → DB/worker desync; coordinator + persist order
 *
 * Manual WASM check (DevTools, after WASM loaded):
 *   const wasmModule = await import('@/wasm-pkg/bitcoin_codex_crypto.js'); await wasmModule.default?.();
 *   const keypair = wasmModule.lab_generate_keypair(); const coinbaseAddress = keypair.address;
 *   const scriptPubkeyHex = wasmModule.lab_address_to_script_pubkey_hex(coinbaseAddress);
 *   const blockHex = wasmModule.lab_mine_block('', 0, scriptPubkeyHex, [], 312500000n, 0n);
 *   const blockEffects = wasmModule.lab_block_effects(blockHex);
 *   console.log(blockEffects.new_utxos?.[0]?.amount_sats);  // expect 312500000
 */

import { readBrowserStorageMigratingLegacyKey } from '@/lib/shared/migrate-browser-storage-key'

const STORAGE_KEY = 'bitcoin-codex_lab_debug'
const LEGACY_STORAGE_KEY = 'bitboard_lab_debug'
const URL_PARAM = 'labDebug'

export function isLabPipelineDebugEnabled(): boolean {
  if (!import.meta.env.DEV) return false
  if (typeof window === 'undefined') return false
  try {
    if (
      readBrowserStorageMigratingLegacyKey(
        window.localStorage,
        STORAGE_KEY,
        LEGACY_STORAGE_KEY,
      ) === '1'
    ) {
      return true
    }
    return new URLSearchParams(window.location.search).get(URL_PARAM) === '1'
  } catch {
    return false
  }
}

function totalSats(utxos: { amountSats: number }[]): number {
  return utxos.reduce(
    (totalSats, utxo) => totalSats + (Number(utxo.amountSats) || 0),
    0,
  )
}

export function labPipelineDebugLog(
  phase: string,
  detail: Record<string, unknown> = {},
): void {
  if (!isLabPipelineDebugEnabled()) return
  const line = `[lab-pipeline] ${phase}`
  console.info(line, { ms: Math.round(performance.now()), ...detail })
}

/** Logs block/UTXO counts for debugging after a lab worker step (LabState-shaped input). */
export function labPipelineSnapshot(
  label: string,
  state: {
    blocks: unknown[]
    utxos: { amountSats: number }[]
    isHydrated?: boolean
  },
): void {
  if (!isLabPipelineDebugEnabled()) return
  labPipelineDebugLog(label, {
    blockCount: state.blocks.length,
    utxoCount: state.utxos.length,
    totalSats: totalSats(state.utxos),
    isHydrated: state.isHydrated ?? true,
  })
}
