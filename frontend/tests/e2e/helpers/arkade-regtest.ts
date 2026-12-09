/**
 * Block counts aligned with repo-root `.env.regtest` (ARKD_VTXO_TREE_EXPIRY=200).
 * See frontend/tests/e2e/fixtures/arkade-regtest/README.md.
 */
export const ARKADE_REGTEST_VTXO_TREE_EXPIRY_BLOCKS = 200

/**
 * Last fraction of VTXO lifetime that WASM treats as the self-renew window
 * (`VTXO_SELF_RENEW_REMAINING_FRACTION`).
 */
const VTXO_SELF_RENEW_REMAINING_FRACTION = 0.1

/** Mine past tree expiry so the operator sweep leaves recoverable VTXOs. */
export const ARKADE_REGTEST_RECOVERABLE_MINE_BLOCKS =
  ARKADE_REGTEST_VTXO_TREE_EXPIRY_BLOCKS + 1

/**
 * Mine until the last 10% of the tree lifetime remains.
 * The previous 40-block expiry used 35, leaving 5 blocks. 10% of 200 is 20, so this is 180.
 */
export const ARKADE_REGTEST_RENEWAL_SOON_MINE_BLOCKS =
  ARKADE_REGTEST_VTXO_TREE_EXPIRY_BLOCKS -
  Math.round(ARKADE_REGTEST_VTXO_TREE_EXPIRY_BLOCKS * VTXO_SELF_RENEW_REMAINING_FRACTION)

/** Unilateral exit delay blocks (ARKD_UNILATERAL_EXIT_DELAY=20). */
export const ARKADE_REGTEST_UNILATERAL_EXIT_DELAY_BLOCKS = 20

/**
 * Blocks to mine so the settlement round's commitment tx confirms, turning a freshly settled VTXO
 * from *preconfirmed* (counted only in the dashboard total) into *confirmed/spendable* so it shows up
 * as a offboard / unilateral-exit candidate. One block stays under the 200-block tree expiry.
 */
export const ARKADE_REGTEST_COMMITMENT_CONFIRM_BLOCKS = 1

export { mineRegtestBlocks, reorgExcludingMempool, fundRegtestAddress, ESPLORA_URL } from './regtest'

/**
 * Default path for WASM-exported boarded wallet JSON (under `frontend/` when E2E runs from there).
 * Set `ARKADE_REGTEST_EXPORT_BOARDED_FIXTURE=1` or this path for E2E export; point Rust at the same file.
 */
export const ARKADE_REGTEST_BOARDED_FIXTURE_DEFAULT = 'test-results/arkade-boarded-fixture.json'

export async function waitForEsploraReady(): Promise<void> {
  const { checkEsploraHealthy } = await import(
    '../../../../scripts/arkade-regtest-health.mjs'
  )
  if (!(await checkEsploraHealthy())) {
    throw new Error('Esplora regtest API is not ready')
  }
}

export async function waitForArkdReady(): Promise<void> {
  const { checkArkdHealthy } = await import('../../../../scripts/arkade-regtest-health.mjs')
  if (!(await checkArkdHealthy())) {
    throw new Error('arkd regtest operator is not ready')
  }
}
