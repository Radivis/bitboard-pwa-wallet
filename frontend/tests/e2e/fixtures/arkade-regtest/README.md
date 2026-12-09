# arkade-regtest E2E fixtures and scenario notes

Local [arkade-regtest](https://github.com/ArkLabsHQ/arkade-regtest) stack for `@regtest` on-chain tests and `@arkade-regtest` Arkade core flows.

Testing strategy and commands: [TESTING.md](../../../../../TESTING.md) at repo root.

**Esplora API quirks (virtual-tree JSON, `/raw` vs `/status`, unilateral-exit pitfalls):** [docs/arkade-regtest-esplora-quirks.md](../../../../../docs/arkade-regtest-esplora-quirks.md) — read before changing `bitcoin-codex-arkade/src/esplora_blockchain.rs` or unilateral-exit progress logic.

## Ports (host)

| Service | URL |
|---------|-----|
| Esplora REST API | `http://localhost:7030/api` |
| Mempool web UI (optional) | `http://localhost:7030` |
| arkd operator | `http://localhost:7070` |

Configured in repo-root [`.env.regtest`](../../../../.env.regtest) (`MEMPOOL_WEB_PORT=7030`).

## Start / stop

```bash
# From repo root
bash scripts/start-arkade-regtest.sh   # compose up + health wait
bash scripts/stop-arkade-regtest.sh

# From frontend/
npm run regtest:clean-start   # wipe volumes + compose up + health wait
npm run test:e2e:regtest
npm run test:e2e:arkade-regtest             # REG-01/02 (recovery, renewal) — mines past the 200-block expiry
npm run test:e2e:arkade-regtest-longexpiry  # REG-03 + REG-04 (collaborative exit, unilateral unroll) — stays under that expiry
npm run test:e2e:arkade-regtest-reg04       # REG-04 only — clean stack + long expiry (isolated debugging)
npm run test:e2e:arkade-regtest-reg07       # REG-07 only — preconfirmed VTXO + automatic unroll
npm run test:e2e:arkade-regtest-signer      # REG-05 signer migration — clean stack + long expiry
```

## One 200-block expiry

`.env.regtest` sets `ARKD_VTXO_TREE_EXPIRY=200` and `ARKD_BOARDING_EXIT_DELAY=180` (boarding stays
below the tree expiry). Core flows mine past that expiry. Exit and migration flows mine far fewer
blocks, so a VTXO created on this stack stays live. The npm scripts that still pass
`ARKD_VTXO_TREE_EXPIRY=200` match the default and clean the stack before those suites.

| Suite | Spec | Tag (`--grep`) | What it does with the 200-block expiry | Tests |
|-------|------|----------------|----------------------------------------|-------|
| Core | `arkade-core-flows-regtest.spec.ts` | `@arkade-regtest` | Mines 201 blocks (recovery) or 180 (renewal) | REG-01 recoverable recovery, REG-02 renewal |
| Exit | `arkade-exit-flows-regtest.spec.ts` | `@arkade-exit-regtest` | Mines about 20 blocks, under the expiry | REG-03 collaborative exit, REG-04 unilateral unroll |
| REG-04 (isolated) | `arkade-reg04-unilateral-unroll-regtest.spec.ts` | `@arkade-reg04` | Same as exit | REG-04 only (faster iteration; same flow) |
| REG-07 (isolated) | `arkade-reg07-preconfirmed-automation-regtest.spec.ts` | `@arkade-reg07` | Preconfirmed, little mining | REG-07 chained preconfirmed topology + automatic unroll |
| Signer migration | `arkade-signer-migration-regtest.spec.ts` | `@arkade-signer-regtest` | Stays under the expiry while the batch runs | REG-05 cooperative migrate after `rotate-signer` |

### REG-05 → Rust fixture (optional)

Export a boarded wallet JSON for `bitcoin-codex-arkade` `cooperative_signer_migration_clears_pending_recovery_due_to_expired_signer_with_boarded_fixture`:

```bash
# from frontend/ — long-expiry stack + E2E (writes test-results/arkade-boarded-fixture.json)
ARKD_VTXO_TREE_EXPIRY=200 REQUIRE_ARKADE_REGTEST=1 VITE_E2E_ARKADE_REGTEST=true \
  ARKADE_REGTEST_EXPORT_BOARDED_FIXTURE=1 \
  npx playwright test tests/e2e/arkade-signer-migration-regtest.spec.ts

# from repo root — consume the same file
ARKADE_REGTEST_BOARDED_FIXTURE=frontend/test-results/arkade-boarded-fixture.json ARKADE_REGTEST_RUN=1 \
  cargo test -p bitcoin-codex-arkade --test signer_migration_session_regtest \
  cooperative_signer_migration_clears_pending_recovery_due_to_expired_signer_with_boarded_fixture -- --ignored --test-threads=1
```

Use a repo path (not `/tmp`) so E2E and `cargo test` see the same file. Look for `wrote boarded wallet fixture for Rust regtest to …` in the Playwright output.

Recovery mines one block past the 200-block expiry. Renewal mines 180 blocks, leaving the last
10% of that lifetime. Collaborative exit and unilateral unroll mine only ~20 blocks, and signer
migration stays under the expiry while its batch runs. A script that changes `ARKD_VTXO_TREE_EXPIRY`
recreates the `arkd` container; the core-flow script restores the `.env.regtest` value.

> **arkd locktime-type constraint:** arkd rejects a config where the delays straddle 512 — *all* of
> `ARKD_VTXO_TREE_EXPIRY`, `ARKD_UNILATERAL_EXIT_DELAY`, `ARKD_CHECKPOINT_EXIT_DELAY`, etc. must be on
> the same side (`<512` block-type, or `≥512` seconds-type). The long-expiry value therefore stays a
> block count `<512` rather than a large seconds value, so the other (small) delays stay valid and
> REG-04's complete-step still satisfies its `ARKD_UNILATERAL_EXIT_DELAY` by mining 20 blocks.

## Block-denominated VTXO timing

`.env.regtest` sets `ARKD_VTXO_TREE_EXPIRY=200` and `AUTOMINE_INTERVAL=0`. Mine explicitly via `node regtest/regtest.mjs mine N` or Playwright helpers.

| Scenario | Blocks to mine (after boarding) | Helper constant |
|----------|--------------------------------|-----------------|
| Recoverable VTXO recovery | 201 | `ARKADE_REGTEST_RECOVERABLE_MINE_BLOCKS` |
| VTXO renewal (last 10% of lifetime remains) | 180 | `ARKADE_REGTEST_RENEWAL_SOON_MINE_BLOCKS` |
| Unilateral complete timelock | 20 after unroll | `ARKADE_REGTEST_UNILATERAL_EXIT_DELAY_BLOCKS` |

## Wallet

E2E uses `TEST_MNEMONIC` from [`helpers/wallet-setup.ts`](../helpers/wallet-setup.ts) for deterministic keys.

## Troubleshooting

- **Container name conflict** (`postgres`, `bitcoin`, … already in use): Bitcoin Codex loads [`docker/arkade-regtest.override.yml`](../../../../docker/arkade-regtest.override.yml) and sets `ARKADE_REGTEST_CONTAINER_PREFIX=bitcoin-codex-regtest-` in `.env.regtest`, so stack containers are named e.g. `bitcoin-codex-regtest-postgres` (your standalone `postgres` container is untouched).
- **Health timeout**: cold Docker pull can take 1–3 minutes on CI; increase `ARKADE_REGTEST_HEALTH_TIMEOUT_MS`.
- **Port 7030 in use**: change `MEMPOOL_WEB_PORT` in `.env.regtest`.
- **`/raw` 404 after broadcast** (relay / REG-07 stuck): mempool v3.3.1 electrum mode exposes `/hex` but not `/raw`. Bitcoin Codex routes host port `MEMPOOL_WEB_PORT` through `esplora_gateway` ([`docker/esplora-gateway/`](../../../../docker/esplora-gateway/)). Check `docker ps` for `bitcoin-codex-regtest-esplora-gateway` and probe `curl -sf -o /dev/null -w "%{http_code}\n" http://localhost:7030/api/tx/<txid>/raw` (expect 200 when bitcoind has the tx). Rebuild after gateway changes: see gateway README.
- **Flaky Esplora index**: helpers poll tip height after `mine`; run `triggerArkadeRailSync` after chain advances.
- **Recoverable banner never appears / boarding settle fails**: repeated E2E runs on the same deterministic wallet leave many boarding UTXOs at the same address. After the cooperative window (`ARKD_BOARDING_EXIT_DELAY=180` wall-clock seconds), settle is rejected (`INVALID_PSBT_INPUT … expired`). Reset the stack before a clean run: `node regtest/regtest.mjs clean && node regtest/regtest.mjs start --profile ark` (or restart from repo root via `scripts/start-arkade-regtest.sh` after `clean`).
- **Boarding settle budget**: with block-denominated `ARKD_BOARDING_EXIT_DELAY=180`, arkd still applies a **~180 second** wall-clock cooperative window (`validateBoardingInput` uses `exitDelay.Seconds()` as seconds). The E2E helper measures that from the confirmation block time and requires the round to finish within 175s. An output that has already flipped to "Unilateral exit only" fails the test immediately.
- **REG-04 complete exit failed with `no matching unrolled VTXOs`**: after unroll, arkd's indexer marks the virtual VTXO `is_spent`/`is_unrolled`, which moves it into the exiting / unspendable buckets (`VtxoList::unspendable()`, compat alias `spent()`) — completion coin-select must search `all()`, not only `all_unspent()`. Fixed in vendored `third_party/ark-client/src/coin_select.rs`; native regression: `ARKADE_REGTEST_RUN=1 cargo test -p bitcoin-codex-arkade --test autonomous_unilateral_exit_session_regtest -- --ignored` (complete without operator sync).
- **`Timed out waiting … from config.webServer`**: Playwright waits for Vite on **`http://127.0.0.1:3100`** (not port 3000). E2E Vite binds to `127.0.0.1` explicitly so IPv6-only `localhost` does not cause a silent hang. The `scripts/e2e-dev-server.mjs` wrapper logs probe progress every 5s. `globalSetup` only checks Docker (Esplora + arkd), not Vite.
- **Signer rotation invalidates in-flight operator state**: the `@arkade-signer-regtest` suite uses a **fresh wallet per test** and calls `restartArkadeOperator` after `rotate-signer` (same isolation pattern as other serial regtest suites). Do not reuse a wallet that boarded before rotation without reloading the session.
- **Unilateral exit stuck / empty step progress**: probe Esplora from the host while the stack is up:
  ```bash
  node regtest/regtest.mjs esplora-tip
  node regtest/regtest.mjs esplora-tx <branch-txid>   # repeat per step txid
  ```
  In the browser (DEV + `VITE_E2E_ARKADE_REGTEST`), dump WASM progress + branch txids:
  ```js
  await window.__e2eExportUnilateralExitDebugSnapshot()
  ```
  REG-07 failures now attach the same Esplora probe output to the Playwright error (see `helpers/esplora-unilateral-exit-diagnostics.ts`).

  ```bash
  # Terminal 1
  E2E_DEV_SERVER_PORT=3100 VITE_E2E_ARKADE_REGTEST=true VITE_ARKADE_OPERATOR_REGTEST=http://localhost:7070 npm run dev

  # Terminal 2 (stack already up)
  REQUIRE_ARKADE_REGTEST=1 VITE_E2E_ARKADE_REGTEST=true npm run test:e2e -- --grep @arkade-regtest
  ```

Contracts: [`doc/features/arkade-regtest-contract.yaml`](../../../../doc/features/arkade-regtest-contract.yaml)
