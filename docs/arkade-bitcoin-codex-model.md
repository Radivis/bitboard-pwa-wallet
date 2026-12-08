# Arkade and Bitcoin Codex wallets

This document records how Bitcoin Codex scopes **Arkade (VTXO / offchain)** relative to **Bitcoin Codex wallets** (`wallet_id`) and **on-chain BDK** descriptor wallets.

For network switching and Esplora, see [`descriptor-wallet-switching.md`](descriptor-wallet-switching.md). For on-chain balance authority, see [`onchain-bitcoin-codex-model.md`](onchain-bitcoin-codex-model.md).

## Separate rail, not BDK changeset

- **On-chain** balance and history come from the BDK wallet (`DescriptorWalletData.changeSet`) and Esplora sync.
- **Arkade** balance and history come from the Arkade operator and **ark-rs** (`bitcoin-codex-arkade` WASM) in `arkade.worker`.
- Do not merge Arkade totals into the BDK dashboard balance.

## One Bitcoin Codex wallet, Arkade accounts per live network

- Arkade state is stored as **accounts** in encrypted `wallet_secrets` (`arkadeAccounts[]`). Each account is this wallet's local Arkade partition for one ASP on one network, with its own `sdkPersistenceJson`, URLs, and canonical `operatorSignerPkHex` from `getInfo`.
- `activeArkadeAccountIdByNetwork` picks the account used for session, dashboard, and sync on `mainnet`, `testnet`, and `signet` (Mutinynet). Switching operators is adding/switching accounts—not merging blobs across ASPs.
- **BitboardArkadePersistence** (`sdkPersistenceJson`, engine `ark-rs`, wire `version: 3`) includes `operator_identity` and an `offchain_vtxo_snapshot` inside `wallet_db`. Balance and history read from the loaded WASM session immediately after unlock (local snapshot + Esplora boarding + on-chain bumper).
- **Operator sync** (`sync_with_operator`) refreshes the snapshot and re-exports `sdkPersistenceJson` to the active account row. `lastSuccessfulOperatorSyncAt` on the account mirrors `lastSuccessfulEsploraSyncAt` for on-chain BDK.
- **Local-first:** Operator failure during a session keeps the last-synced blob; the dashboard may show a stale banner until operator sync succeeds this unlock.

## Persistence in the worker

`bitcoin-codex-arkade` exports a `BitboardArkadePersistence` JSON envelope (`version: 3`) after critical RPCs, operator sync, and on `closeSession`. Unsupported or malformed blobs start from an empty `wallet_db` on session open.

### Offchain receive derivation cursor

`walletDb` inside `sdkPersistenceJson` stores the offchain receive cursor as **one scalar**:

- `offchain_next_derivation_index: u32` — next index to assign on reveal (`Bip32KeyProvider::next_index`); after the first reveal of index `0`, the value is `1`.
- Display index on peek: `max(0, offchain_next_derivation_index - 1)` when `next > 0`, else `0` on first use.

Do **not** persist arrays of derivation indices or per-index metadata in `sdkPersistenceJson`; that pattern bloated encrypted secrets and caused failed writes. Session open restores the scalar, warms the key cache locally for `0..index`, and read paths (`getAddress`, balance, history) never block on wallet-secrets re-encrypt.

### Offchain VTXO snapshot and signer-aware balance

`wallet_db.offchain_vtxo_snapshot` stores the last operator-synced VTXO list plus `server_pk_hex` on each `VirtualTxOutPointRecord`. That per-VTXO operator signer key lets the wallet **recompute** balance buckets offline using cached `getInfo` and the current wall clock—same rules as live `offchain_balance()` in ark-client.

Balance buckets (`pre_confirmed`, cooperatively spendable `confirmed`, `recoverable`, `pending_recovery` in ark-client) are **not** stored as separate persisted totals. After operator signer rotation cutoff, funds on a deprecated key appear in `pending_recovery_due_to_expired_signer_sats` until unilateral exit or recoverable settlement. Re-sync refreshes vtxo rows and `server_pk_hex` values.

### Balance buckets and how they combine

Arkade balance is not one monolithic number. Bitcoin Codex classifies funds into buckets at several layers, then maps them to dashboard fields in `bitcoin-codex-arkade/src/balance_display.rs` (`build_arkade_balance_dto`).

#### Layer 1 — VTXO state (`ark-core` `VtxoList`)

Each VTXO in `wallet_db.offchain_vtxo_snapshot` lands in exactly one state bucket:

| Bucket | Meaning |
|--------|---------|
| **pre_confirmed** | Incoming Ark payment, not yet batch-settled (`is_preconfirmed`) |
| **confirmed** | Batch-settled, normally cooperatively spendable offchain |
| **recoverable** | Expired, operator-swept, or sub-dust — not sendable offchain, but recoverable via batch settle |
| **unspendable** | Not offchain-spendable: finalized outputs (`is_spent` / `is_swept`) plus the **exiting** sub-bucket below. Upstream ark-core named this `spent()` — misleading because it is not the `is_spent` flag alone. |
| **exiting** (sub-bucket of unspendable) | `is_unrolled && !is_spent` — unilateral exit awaiting on-chain completion |

Unilateral exits move VTXOs into **exiting** after unroll until completion sets `is_spent`.

#### Layer 2 — Signer-aware offchain totals (`compute_offchain_balance`)

Replayed from the snapshot (same rules as live `ark-client::offchain_balance`):

| Bucket | Source |
|--------|--------|
| **pre_confirmed_sats** | `pre_confirmed` ∩ signer-spendable |
| **confirmed_sats** | `confirmed` ∩ signer-spendable |
| **recoverable_sats** | all `recoverable` |
| **pending_recovery_due_to_expired_signer_sats** | `pre_confirmed`/`confirmed` locked under a **deprecated operator signer** past cooperative cutoff (maps from ark-client `pending_recovery()`) |

**Gross spendable offchain** = `pre_confirmed_sats + confirmed_sats`. VTXOs in **unspendable** (including **exiting**) are excluded.

#### Layer 3 — Bitcoin Codex sub-buckets

| Bucket | What it is |
|--------|------------|
| **recoverable_settleable** | Operator-swept or sub-dust recoverable VTXOs — actionable via **Recover now** |
| **recoverable_pending_operator_sweep** | Client-expired VTXOs awaiting operator sweep before batch settle is safe |
| **boarding_spendable** | Confirmed on-chain UTXOs on the boarding address, ready to settle into VTXOs |
| **boarding_pending** | Unconfirmed boarding UTXOs |
| **onchain_bumper** | Confirmed sats in the P2A bumper wallet (exit fees only — not Ark spendable balance) |
| **unilateral_exit_in_progress** | Sum of VTXO exit records in `tagged`…`complete_ready` (pipeline; not `exited`) |
| **collaborative_exit_in_progress** | Open CollaborativeExit pending-intent amount, or a retain-until-spendable-drops deduction after join Completed while the snapshot still lists those VTXOs as spendable. Cancel restores spendable immediately. |

#### Layer 4 — Dashboard fields

| Field | Formula / rule |
|-------|----------------|
| **offchain_spendable_sats** | Gross spendable offchain minus **collaborative_exit_in_progress** and **unilateral_exit_in_progress** amounts still in that gross |
| **confirmed_sats** | `offchain_spendable_sats + onchain_bumper_sats` (same collaborative + unilateral in-progress subtraction) |
| **total_sats** | Gross offchain + recoverable sub-buckets + pending recovery + bumper + boarding pending, minus collaborative_exit_in_progress and unilateral_exit_in_progress amounts still in that gross |
| **Dashboard headline** (UI) | `offchain_spendable_sats + boarding_spendable_sats` |

**Unilateral exit in progress** is the pipeline line from VTXO records (`tagged` onward). Headline spendable drops at **job start** by subtracting that in-progress amount while it is still in gross spendable. After 6-conf unroll, ark-core already drops those VTXOs from gross — do not subtract the line again. See [Unilateral vs collaborative exit balance timing](#unilateral-vs-collaborative-exit-balance-timing) for the phase handoff.

**Collaborative exit in progress** is still subtracted while the snapshot lists the exiting VTXOs as spendable; pending exit deduction records track that gap until operator sync updates the snapshot.

Operator access from the browser uses **REST** (`ark-rest` + grpc API shim), not grpc-web.

## Exiting to on-chain

Unilateral-exit protocol, gotchas, XState machine, and WASM proceed step: [unilateral-exit.md](unilateral-exit.md). Persistence (materials, records, job/prefs/failure): [persistence/unilateral-exit.md](persistence/unilateral-exit.md).

Management → Arkade offers two paths:

| Path | Operator required | Use when |
|------|-------------------|----------|
| **Collaborative exit** | Yes | Default; batches with operator; one settlement to your `bc1` address |
| **Unilateral exit** | No (after unroll) | Operator down or you need trustless exit; per-VTXO; multiple on-chain txs |
| **Autonomous mode** | No (explicit, persisted switch) | Do not contact this ASP (down or untrusted); reuses `cached_operator_info` + per-VTXO `unilateral_exit_materials`; only unilateral exit allowed; Esplora still required; survives reload |

Collaborative exit and unilateral unroll are implemented in `bitcoin-codex-arkade` (`collaborative_redeem`, `proceed_unilateral_exit_step`, etc.). **Autonomous mode** branches the same unilateral exit RPCs to snapshot-backed materials instead of ASP indexer/batch APIs. The on-chain **bumper** is BIP84 account 0 (same HD account as the SegWit-0 descriptor row). **Boarding** uses the mnemonic master key as a single keypair, not that BIP84 account.

**Unilateral exit control:** Management links to `/wallet/arkade/unilateral-exit`. The control page is a view of the XState actor: merged DAG (React Flow + d3-dag), multi-leaf selection, one virtual tx per `arkade_proceed_unilateral_exit_step`. Proceed is non-blocking; the machine polls until the current step has **1 confirmation**. A host virtual tx is marked `is_unrolled` only after **6 confirmations**. Shared-leaf and automation details: [unilateral-exit.md](unilateral-exit.md).

### Unilateral vs collaborative exit balance timing

Unilateral and collaborative exits use **different balance mechanics**. While a CollaborativeExit pending batch intent is open, `collaborative_exit_in_progress_sats` is that intent’s amount (VTXOs stay cooperatively spendable in the snapshot). After join **Completed**, a retain-until-spendable-drops pending deduction covers the gap until operator sync removes those VTXOs. **Cancel** drops the intent and that deduction so net spendable is restored immediately.

Unilateral exit is more subtle: the **same sats** are tracked in different snapshot buckets as unroll progresses, while `unilateral_exit_in_progress_sats` stays stable for the UI “exit pipeline” line.

| Phase | Snapshot state | In gross spendable? | `unilateral_exit_in_progress` source | Subtract from net spendable? |
|-------|----------------|---------------------|--------------------------------------|------------------------------|
| Before job | `confirmed` | Yes | 0 | No |
| Job start (`tagged`) | still `confirmed` | Yes | VTXO exit records `tagged`…`complete_ready` | Yes — unilateral exit in progress still in gross |
| During unroll (`host_broadcast_attempted`…`host_confirmed`) | still `confirmed` | Yes | same records | Yes — still in gross |
| After unroll (`unrolled` / `complete_ready`) | **exiting** (`is_unrolled = true`, `is_spent = false`) | No — excluded by `VtxoList` | same records | No — already excluded from gross |

Optimistic UI (`arkade-exit-balance-optimistic.ts`) at START/tag bumps `unilateralExitInProgressSats` **and** reduces `confirmedSats` / `offchainSpendableSats` / `totalSats`, matching WASM spend-lock. After refetch, display uses WASM fields; do not subtract the in-progress line again.

**Handoff between tagged spend-lock and exiting sub-bucket**

1. Job start → `tag_unilateral_exit_plan` upserts records at `tagged`; spend-lock applies immediately (send / collab / renew / delegate refuse those outpoints). Recover and signer-migrate are not spend-locked; they still skip in-progress pipeline outpoints so they do not race an active unroll.
2. Proceed registers a host-tx observation → records on that host advance to `host_broadcast_attempted`.
3. Esplora probing advances `host_relayed` / `host_confirmed` / `unrolled` (`is_unrolled` at 6 confs). Gross spendable drops **before** operator sync realigns the snapshot.
4. `exit_balance_components` keeps the pipeline line from records and subtracts from net spendable **only** the unilateral-exit-in-progress amounts still in gross. After step 3, do not subtract the line again.
5. Complete success → `exited`; claimable unrolled rows can complete without in-progress membership (`ARK-EXIT-31`).

Bitcoin Codex keeps the **exit line amount stable** across steps 1→4. Net spendable must not subtract `unilateral_exit_in_progress_sats` after step 3 — doing so double-counted the exit against unrelated VTXOs (e.g. a fresh boarding credit). Collaborative exit has no unroll handoff: the in-progress line comes from the open CollaborativeExit intent, then a Completed retain deduction until snapshot spendable drops; Cancel must not leave that line in place.

Implementation touchpoints: `build_arkade_balance_dto` (WASM), `exit_balance_components` / `vtxo_exit_records` (persistence), `arkade-exit-balance-optimistic.ts` (React Query cache).

**Spend-lock from `tagged` is current** (`ARK-EXIT-27`). Headline spendable drops at job start. Send / collab / renew / delegate refuse spend-locked outpoints (pipeline plus `funding_lost` while the coin is still in gross). Recover and signer-migrate are not spend-locked (`ARK-REC-08`): they exclude in-progress pipeline membership only, so a `funding_lost` coin remains recoverable or migratable if the operator still lists it. Unrolled+ records survive snapshot replace (`ARK-EXIT-12`). Leftover 0.3.4-dev `unilateral_exit_watches` JSON is ignored.

### Post-unroll operator contract (ARK-EXIT-11)

Unroll and complete do **not** call the ASP. After each proceed-step broadcast, the XState machine waits until Esplora reports **1 confirmation** on the current virtual tx. WASM stamps local `is_unrolled` only when the host tx has **6 confirmations**. Operator indexer catch-up happens later, if at all, during a separate operator sync.

- **Sticky merge:** `merge_sticky_unrolled_flags` preserves local `is_unrolled` for VTXOs still returned by the operator while ASP lags, and only when a host-tx observation has 6 confirmations or a VTXO exit record is `unrolled` / `complete_ready` (ARK-EXIT-12). Tag-time records must not keep the flag. Missing unrolled+ rows are reconciled from those records.
- **Record reconcile:** After each operator sync, `reconcile_exiting_vtxo_records` iterates unrolled+ VTXO exit records with targeted `list_vtxos_for_outpoints` and narrow Esplora probes per the truth table — never clears exiting state on full-list absence alone (ARK-SYNC-03).

Residual edge cases where ASP reports `is_swept` without `is_unrolled` during an abandoned unilateral exit (cooperative recover override) remain documented in deferred Operation Labyrinth Step 3 work; recover + SSE fixes addressed the common stuck-wallet path.

### Unilateral exit vs recoverable and expiry UX

Vendored **ark-core** classifies `is_unrolled && !is_spent` VTXOs into the **exiting** sub-bucket before recoverable (aligned with arkd `recoverable_only`, which excludes `Unrolled`). `is_recoverable()` also returns false when `is_unrolled`.

During the **pre-unroll** window, tagged-or-later VTXO exit records exist while the VTXO is still in `confirmed`. Bitcoin Codex excludes **pipeline** outpoints from recover so recover does not race an active unroll. Expiry / renew use the **spend-lock** set (`ARK-REC-08` / `ARK-EXIT-27`).

| Surface | Implementation | Exclude set |
|---------|----------------|-------------|
| Recoverable settleable / pending-operator-sweep counts, **Recover now**, signer-migrate, pending-recovery-due-to-expired-signer | `recoverable_vtxo_buckets_from_list` / `pipeline_outpoints()` | Pipeline (`tagged`…`complete_ready`) only — not `funding_lost` |
| Expiring-soon count and **Renew VTXOs now** | `expiring_outpoints` | Spend-lock (pipeline ∪ `funding_lost`) |
| Earliest expiry indicator | `vtxo_expiry_status` (`earliest_expires_at` scan) | Spend-lock (pipeline ∪ `funding_lost`) |

Contract `ARK-REC-08`. Recover / migrate are not spend-locked. Renew / expiry / send / collab / delegate are.

### Unilateral exit completion coin-select (vendor fork)

After unroll, completing the exit spends on-chain UTXOs that fund the exit PSBT. Upstream `ark-client` coin-select requires Esplora `confirmation_blocktime` and skips inputs without it. Bitcoin Codex vendors a permissive fork in `third_party/ark-client/src/coin_select.rs` (`coin_select_vtxo_outpoints_for_onchain`):

- **Why:** arkade-regtest and other minimal Esplora backends often omit `block_time` even for confirmed txs. Requiring blocktime blocked REG-04 completion tests and local unilateral-exit debugging. Production paths usually get blocktime from Esplora; `bitcoin-codex-arkade` also backfills from `/tx/{txid}/status` when the address UTXO listing omits it.
- **Behavior:** Missing blocktime is treated as epoch zero for timelock checks; inputs are still selectable. The completion fee estimate includes `missingBlocktimeInputs` (virtual outpoint + on-chain outpoint) and the UI shows a non-blocking warning (contract `ARK-EXIT-04`).
- **Not a mainnet trust relaxation by design:** The fork exists for regtest convenience and indexer-gap tolerance; missing blocktime should be rare on well-behaved Esplora.

## Mnemonic alignment

- Same BIP39 mnemonic as the Bitcoin Codex wallet; Arkade uses `MnemonicIdentity` (BIP86 account 0).
- Arkade **receive addresses** (`ark1` / `tark1`) differ from on-chain `bc1` receive addresses.
- `delegatorProvider` is set at **first** Arkade wallet creation per network; it changes the offchain tapscript.

## Delegator (Fulmine)

- Default delegator URLs are selected by `NetworkMode` (see `arkade-endpoints.ts`).
- Bitcoin Codex-hosted Fulmine renews VTXOs without holding user keys (presigned intents).
- Users should read Library / SECURITY for operator and delegator trust.

## Labnet and regtest

- **Labnet** and **regtest** have no Arkade UI in v1.
- Regtest Fulmine is reserved for a later phase.

## Lightning

- Arkade is an alternative L2 path for education, not a replacement for optional NWC Lightning connections.

## Operator signer rotation

When an Arkade operator rotates its signing key, `getInfo` advertises the new `signerPubkey` and lists the previous key under `deprecatedSigners` with a cooperative cutoff timestamp. Bitcoin Codex uses **rust-sdk** rotation support (`Info::signer_status_at`, `migrate_deprecated_signer_vtxos`, deprecated-aware `discover_keys`).

| Regime | Condition | Bitcoin Codex behavior |
|--------|-----------|-------------------|
| **Current** | Stored signer matches live signer | Normal session |
| **Migratable / Due now** | Stored signer is deprecated, cooperative window open | Session opens; banner may offer cooperative migration to current signer |
| **Expired** | Deprecated signer past cutoff | Session opens for recovery; cooperative send/migrate unavailable; unilateral exit or recoverable settle |

Contracts `ARK-ROT-01` through `ARK-ROT-05` in `doc/features/arkade.yaml` define session open, persistence re-stamp, error messaging, and Management banner behavior.

Cooperative fund migration uses `migrate_deprecated_signer_vtxos()` (vendored ark-client 0.12.0). Bitcoin Codex loops migrate passes internally until cooperative work is complete (or a pass cap), and **only then** re-stamps `operator_identity` with the current operator signer. Partial passes keep the migration banner and deprecated signer in persistence; the UI prompts **Migrate again** until complete. Post-cutoff funds appear in `pending_recovery_due_to_expired_signer` until unilateral exit or recoverable settlement; a **pending-recovery-due-to-expired-signer banner** on Dashboard and Management links to unilateral exit when `pendingRecoveryDueToExpiredSignerSats > 0`. This is **not** the admin `WalletInitializerService_Restore` API (operator on-chain wallet setup only).

## Operator digest as terms-of-service gate

The ASP `getInfo` digest is treated as a fingerprint of operator terms and configuration. When it changes relative to the last **accepted** `cached_operator_info`, Bitcoin Codex stores that `getInfo` as `pending_operator_info`. Trust is pending while both records exist and their digests differ:

- **Strong ToS:** operator sync does not persist snapshot, materials, watches, or a new accepted cache until the user explicitly chooses.
- **Pending staging:** live `getInfo` is stored as `pending_operator_info` for an offline field-level diff. A later live digest that matches the accepted cache drops that pending record on session open and on sync, because there is nothing left to review (`ARK-TRUST-10`).
- **Review:** a blocking modal enters autonomous mode with the **accepted** cache, and its only action, Review changes, opens the operator info page. Leaving autonomous mode stays blocked until accept. Accept copies the pending record into the accepted cache, drops `pending_operator_info`, and then leaves autonomous mode through the normal exit.
- **Reload:** while trust is pending, session open does not overwrite accepted cache from live `getInfo`. If autonomous mode was persisted, restore the review banner (`reviewingInAutonomous`) instead of the blocking modal (`ARK-TRUST-06`). Otherwise the blocking modal opens again and enters autonomous mode.

Contracts `ARK-TRUST-01` through `ARK-TRUST-10` in `doc/features/arkade.yaml` define persistence, modal UX, and autonomous exit guards.

### Recoverable vs pending recovery due to expired signer (manual batch recover)

| Bucket | Typical cause | User action in Bitcoin Codex |
|--------|---------------|-------------------------|
| **pending_recovery_due_to_expired_signer** | Deprecated operator signer past cooperative cutoff; VTXO not yet expired/swept | Unilateral exit path; shown in balance breakdown, not the recoverable banner |
| **recoverable** | Expired, operator-swept, or sub-dust VTXOs | Non-blocking banner on Dashboard and Management with count, total, optional fee estimate, and **Recover now** (`settle_vtxos` on recoverable outpoints only—no boarding, no auto-recover on sync) |

Contracts `ARK-REC-01` through `ARK-REC-06` in `doc/features/arkade.yaml` define banner visibility, fee display, and the user-initiated recover action.

## Upstream Arkade issues

Operator/protocol bugs that Bitcoin Codex cannot fully fix in vendor forks are tracked in [arkade-upstream-fix-proposals.md](arkade-upstream-fix-proposals.md).
