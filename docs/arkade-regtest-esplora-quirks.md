# arkade-regtest Esplora quirks

The arkade-regtest stack ships a **minimal Esplora-compatible API** on port 7030 (`MEMPOOL_WEB_PORT` in `.env.regtest`). Bitcoin Codex adds an **`esplora_gateway`** container ([`docker/esplora-gateway/`](../docker/esplora-gateway/)) in front of mempool's web UI: it serves `GET /tx/{txid}/raw`, confirmed and mempool `/status`, on-network JSON `status`, `/blocks/tip/height`, `/outspend`, `POST /txs/package`, and `POST /tx` from bitcoind, and proxies everything else to `mempool_web`. It is still not identical to production Esplora in every edge case. Wallet and test code must account for remaining differences or unilateral-exit flows (REG-04, REG-07) and other on-chain paths will misread chain state.

**Stack setup and E2E commands:** [frontend/tests/e2e/fixtures/arkade-regtest/README.md](../frontend/tests/e2e/fixtures/arkade-regtest/README.md)

**Implementation:** `bitcoin-codex-arkade/src/esplora_blockchain.rs` (`EsploraBlockchain`, `map_tx_confirmations`, `find_tx_at`, `is_tx_relayed_on_network`).

---

## Three endpoints, three behaviors

For the same `txid`, regtest Esplora endpoints can disagree. Do not assume “visible on one endpoint ⇒ visible on all” or “relayed ⇒ same as confirmed.”

| Endpoint | Typical regtest behavior | Safe to use for |
|----------|--------------------------|-----------------|
| `GET /tx/{txid}/merkle-proof` | **404** from `esplora_gateway` (mempool returns **500**, which rust-esplora-client retries 6× and stalls progress polls) | Confirmation when present; treat missing as "not confirmed" (never fail the poll) |
| `GET /tx/{txid}/status` | **`esplora_gateway` answers from bitcoind** when the tx is in a block (`confirmed: true`) or in the mempool (`confirmed: false`). Proxy only when bitcoind does not have the tx; that proxied body can still be a virtual-tree stub | **Primary** confirmation depth (`map_tx_confirmations` main path) |
| `GET /tx/{txid}` (JSON) | Often available for **virtual-tree artifacts before relay**. When bitcoind has the tx, the gateway overwrites `status` from bitcoind so a stale Fulcrum `confirmed: true` cannot survive a reorg, and a mined tx gets `block_height` so Bark can leave `AwaitingConfirmation` | Loading tx bytes when raw is missing (`find_tx_at` fallback); confirmation depth only after `/raw` |
| `GET /blocks/tip/height` | **`esplora_gateway` returns bitcoind `getblockcount`** | Confirmation-cache invalidation (`prepare_confirmation_scan`) |
| `GET /tx/{txid}/raw` | **200** when bitcoind has the tx in **mempool or chain** (not wallet-only); **404** otherwise (`esplora_gateway`) | Strict “on real network” check (`is_tx_relayed_on_network`) |

**Confirmed on regtest** usually means: `get_tx_status` succeeds and reports a block height.

**Relayed on regtest** (`/raw` returns bytes) means bitcoind accepted the tx into mempool or chain. It is **not** equivalent to “step complete” (confirmations still gate `step_index`).

---

## Virtual-tree JSON before relay

The operator indexer can expose virtual unroll branch txs via JSON `/tx/{txid}` **before** those txs are accepted into bitcoind's mempool (`/raw` still 404). That JSON is useful for building the next step but must not be treated as:

- proof the tx was broadcast successfully,
- proof the tx has confirmations, or
- proof a unilateral-exit step is complete.

`map_tx_confirmations` handles this on the **404 or unconfirmed `/status`** path: require `/raw` before consulting JSON `/tx/{txid}` for confirmation depth. The `/status.confirmed` path also requires `/raw` so proxied mempool stubs cannot mint 1-conf.

**Pitfall:** `/status` may return **200 OK** with `confirmed: false` for a virtual-tree stub (not only 404). Treating that as final `0` confirmations without checking merkle proof or relayed `/raw` + JSON status breaks step progress after mining.

---

## Correct use of relay vs confirmation in wallet code

These rules are intentional; violating them has caused full-day regressions (REG-04 / REG-07 stuck at “Step 1 of N”, or lock/unlock rewinding to “Step 2 of N”).

### Step completion (unilateral unroll progress)

Use **confirmation depth** from `get_tx_confirmations` / `map_tx_confirmations`:

- `first_incomplete_step_index`
- `current_step_waiting_since`
- `node_statuses_for_plan` / `node_status_label`
- host-tx finality (`host_tx_reached_finality`)

**Positive confirmations require `/raw`.** `GET /tx/{txid}/status` with `confirmed: true` is not enough on its own.

`esplora_gateway` answers `/status` from bitcoind when the tx is **in a block or in the mempool**. A mempool tx (including one returned there by `invalidateblock`) is `{ "confirmed": false }` and is not proxied. Proxy remains only when bitcoind does not have the tx, which is where virtual-tree stubs can still claim `confirmed: true` while `/raw` is 404. Skipping that unpublished first virtual tx as complete:

1. puts the cursor on **step 2**,
2. after lock (WASM confirmation cache gone) **starts at step 2 again**,
3. `submitpackage` of the child fails with `package-not-child-with-unconfirmed-parents`,
4. REG-04 mines forever while the UI says waiting for confirmation.

`map_tx_confirmations` therefore requires `GET /tx/{txid}/raw` (mempool or chain) before trusting `/status.confirmed`. When `/status` is missing or still `confirmed: false`, `confirmations_for_relayed_tx` already required `/raw` before consulting JSON `/tx/{txid}`. For a tx bitcoind has, that JSON `status` is the same bitcoind view, so a reorg to the mempool stays at 0 confirmations.

`esplora_gateway` serves `/raw` from bitcoind for mempool **or** chain, so a mined unroll step is visible on `/raw`. `/blocks/tip/height` is `getblockcount`, so the in-process confirmation cache drops when Core's tip moves. Do not treat indexer JSON presence as 1-conf.

### Broadcast gating (unilateral `proceed`)

`is_tx_relayed_on_network` (**raw only**) is appropriate here:

- skip rebroadcast when the step tx is already on the network,
- tolerate RPC `-25` / “already in mempool” when raw shows the tx exists.

With `esplora_gateway`, `/raw` should return **200** shortly after a successful package broadcast. The persisted `current_step_waiting_since` stamp remains a causal fallback if Esplora is unreachable; it is not a substitute for `/raw` when the gateway is healthy.

This is **not** a substitute for waiting on confirmations; the UI/automation runner polls progress separately.

### Loading transaction bytes (`find_tx_at`)

Try `/raw` first; fall back to JSON `/tx/{txid}` so commitment / virtual-tree txs remain loadable on regtest when the tx is not yet in bitcoind's mempool.

---

## Unilateral exit completion detection

Separate from step progress: detecting that the **final exit sweep** spent a VTXO.

**Pitfall:** each unroll CPFP step spends the previous branch tx at **`vout 0`**. Treating “anything spent `vout 0` of the branch tip” as exit completion causes false `is_spent` / “Finalized” UI without a completion tx.

**Rule:** completion probes must target the **actual virtual VTXO outpoint** `(host_txid, virtual_vout)`, not arbitrary branch-tip spends. See `detect_exiting_vtxo_completion_on_esplora` in `bitcoin-codex-arkade/src/session/unilateral_exit/onchain.rs`.

---

## Other regtest Esplora gaps

| Gap | Wallet handling |
|-----|-----------------|
| `GET /tx/{txid}/raw` missing on stock mempool electrum API | Bitcoin Codex `esplora_gateway` serves `/raw` from bitcoind; ensure container `bitcoin-codex-regtest-esplora-gateway` is running on `MEMPOOL_WEB_PORT` |
| Browser WASM `Failed to fetch` on Esplora `/raw` (sync-error, topology errors) | `esplora_gateway` must send CORS headers on `/raw` responses (same as proxied mempool routes); rebuild/restart `esplora_gateway` after gateway code changes |
| REG-07 stuck at “Step 1 of N” after mining (`/raw` 200, `/status` still `confirmed: false`) | Rebuild `esplora_gateway` so confirmed `/status` comes from bitcoind; stale mempool electrum status alone must not gate `step_index` |
| REG-07 / progress polls hang for minutes (`checkingProgress`) | Rebuild `esplora_gateway` so `/merkle-proof` returns **404** immediately; mempool **500** triggers six esplora-client retries per node |
| `/fee-estimates` 404 | `map_fee_rate` falls back to `MIN_FEE_RATE_SAT_PER_VB` |
| `POST /txs/package` without `Content-Type: application/json` | arkade-regtest mempool returns generic `submitpackage` / `sendrawtransaction` RPC `-1`; vendored `esplora-client` sets the header on package submit |
| Address UTXO listings omit `block_time` | Vendored `coin_select` + status backfill; see [arkade-bitcoin-codex-model.md](arkade-bitcoin-codex-model.md) § unilateral exit completion coin-select |
| Bumper confirmed balance stays 0 after a mined faucet (BDK reads `/scripthash/.../txs`, which electrum marks unconfirmed, and `/blocks` can be a different chain than bitcoind `/tx` anchors) | Rebuild `esplora_gateway` so scripthash history status, `/blocks`, `/blocks/tip/hash`, and `/block-height/:height` come from bitcoind |
| Indexer lag after `mine` | E2E helpers poll tip height / call `triggerArkadeRailSync`; see fixture README troubleshooting |

---

## Anti-patterns (do not reintroduce)

1. **`/status.confirmed` without `/raw`** — treating indexer/virtual-tree JSON stubs as 1-conf. Skips the first unpublished virtual tx (UI step 2); lock/unlock rewinds; REG-04 mines forever on `package-not-child-with-unconfirmed-parents`.
2. **JSON-only presence as confirmed** — using `/tx/{txid}` JSON alone (without `/raw`) for confirmation counts on virtual-tree txs.
3. **Stale `/status` unconfirmed** — returning `0` confirmations when `/status` is `200` with `confirmed: false` but the tx is in a block (use relayed `/raw` + JSON status).
4. **Blocking `proceed` in WASM** — removed in favor of non-blocking proceed + frontend/automation polling; if changing this, keep confirmation-based progress detection and retry broadcast when a step stays at 0 confirmations.
5. **E2E timeout inflation** — regtest failures from (1)–(3) look like “needs more mines / longer timeout”; fix Esplora semantics first (project rule: no E2E wait tinkering without explicit approval).

---

## Regression reference

When REG-04 / REG-07 stuck at “Step 1 of N” despite mining, or lock/unlock rewinds to “Step 2 of N”, compare `map_tx_confirmations` against the `/raw` gate on `/status.confirmed` and `esplora_gateway` `/status`+`/raw` from bitcoind.

---

## Related tests

| Test | What it exercises |
|------|-------------------|
| E2E `@arkade-reg04` | Manual unilateral unroll + mining |
| E2E `@arkade-reg07` | Preconfirmed VTXO + automatic unroll |
| `bitcoin-codex-arkade/tests/autonomous_unilateral_exit_session_regtest.rs` | Native proceed-step unroll + complete in autonomous mode (Docker) |
| `bitcoin-codex-arkade/tests/preconfirmed_unilateral_exit_proceed_regtest.rs` | Chained preconfirmed first-step broadcast, and a one-confirmation reorg that leaves the package in the mempool |
| `cargo test -p bitcoin-codex-arkade --lib` | Unit coverage for orchestrator helpers |

Contracts: `doc/features/arkade-regtest-contract.yaml` (REG-04, REG-07).
