# Wallet switch: sequenced tickets

Planning note. Nothing in this sequence is implemented. The tickets below are the cleanup and product work that should land before wallet switching is treated as mature as network switching.

Related:

- Current descriptor switch: [descriptor-wallet-switching.md](../descriptor-wallet-switching.md)
- Current wallet switch: `prepareActiveWalletSwitch` in `frontend/src/lib/wallet/prepare-active-wallet-switch.ts`
- WASM slot plan: [bitcoin-codex-crypto/docs/wallet-session-migration.md](../../bitcoin-codex-crypto/docs/wallet-session-migration.md)
- Who starts a rail: [wallet-session-context-and-rail-reconciler.md](./wallet-session-context-and-rail-reconciler.md)
- Who may paint or persist: [dashboard-scope-guards.md](./dashboard-scope-guards.md)
- Rail lifecycle today: [wallet-rail-lifecycle.md](../wallet-rail-lifecycle.md)
- Optional later machines: [implicit-state-machines.md](./implicit-state-machines.md)
- Feature contracts: [doc/features/wallet.yaml](../../doc/features/wallet.yaml), [doc/features/wallet-lifecycle.yaml](../../doc/features/wallet-lifecycle.yaml)

Each ticket writes or extends the yaml contracts first, then follows the TDD protocol. Existing future notes stay the detailed specs. This file only sequences them.

---

## Why this order

Wallet switching today store-locks, sets `activeWalletId`, and relies on bootstrap to load the next wallet. It does not persist the outgoing BDK changeset, does not go through `orchestrateLock`, and does not unload the crypto worker. Network switching already saves, loads, commits, and stays unlocked.

Two cleanups make that product work safe:

1. Frontend session model: one context decides which rails run, and one scope decides which finished work may paint or persist.
2. WASM `WalletSession`: the committed descriptor wallet is an explicit handle, so persist / load / unload stop depending on the implicit `ACTIVE_WALLET` slot.

XState for the rail orchestrators is not in this sequence. The current load / sync / save phases can stay. A switch machine is optional after the product tickets.

Bark is in scope even where an older note still names three rails. [dashboard-scope-guards.md](./dashboard-scope-guards.md) predates the Bark rail. Every scope ticket includes Bark.

---

## Sequence

| Id | Ticket | Depends on | Spec |
|----|--------|------------|------|
| WSW-01 | Spec wallet switching | — | this note, [wallet.yaml](../../doc/features/wallet.yaml) |
| WSW-02 | Session context and desired rail scopes | WSW-01 | reconciler step 1 |
| WSW-03 | Active dashboard scopes and publish helpers | WSW-01 | dashboard-scope step 1 |
| WSW-04 | Publish sites and scoped snapshots | WSW-03 | dashboard-scope steps 2–3 |
| WSW-05 | Rail reconciler replaces feature-activation hooks | WSW-02 | reconciler step 2 |
| WSW-06 | Move rail triggers; commit dashboard scope | WSW-04, WSW-05 | reconciler step 3, dashboard-scope step 4 |
| WSW-07 | Queries read context and scope keys | WSW-06 | reconciler step 4, dashboard-scope step 5 |
| WSW-08 | `WalletSession` Phase 1: session sync and export | WSW-01 | wallet-session-migration Phase 1 |
| WSW-09 | `WalletSession` Phase 2: committed wallet is a handle | WSW-08 | wallet-session-migration Phase 2 |
| WSW-09* | `WalletSession` Phase 3: remove the implicit slot (optional) | WSW-09 | wallet-session-migration Phase 3 |
| WSW-10 | Wallet switch persists the outgoing descriptor | WSW-06 | this note |
| WSW-11 | Wallet switch loads the next wallet and stays unlocked | WSW-09, WSW-10 | this note |
| WSW-12 | Wallet switch queue, abort, placeholders, shared mutation | WSW-11 | this note, descriptor-wallet-switching |
| WSW-13 | Locked, near-zero, overlap, and delete-intent switch paths | WSW-12 | this note |

WSW-02 and WSW-03 can run in parallel. WSW-04 and WSW-05 can run in parallel. WSW-08 can start as soon as WSW-01 exists, beside the frontend tickets.

Do not start WSW-10 until WSW-06 has landed. Do not start WSW-11 until the committed wallet is a session handle. WSW-09* is optional: take it after WSW-09 when there is time. Prefer landing it before WSW-11 so wallet switch never ships on the compatibility shim. WSW-10 and later do not wait for it.

---

## WSW-01 Spec wallet switching

[wallet.yaml](../../doc/features/wallet.yaml) has a network-switch user story and no wallet-switch story. Write the contracts before any cleanup ticket changes behavior.

Add to `wallet.yaml` and `wallet-lifecycle.yaml`:

- User story: switch the active Bitcoin Codex wallet from the header drawer and from the Wallets page.
- Unlocked switch with a live secrets session stays unlocked, persists the outgoing on-chain changeset, loads the target wallet, and starts that wallet’s rails.
- Locked switch updates the active wallet id only. WASM load waits for the next unlock.
- Near-zero switch restores or reuses the secrets session and finishes bootstrap for the new wallet.
- A second switch replaces the first. The superseded switch does not commit.
- Late work from the previous wallet does not paint the new dashboard and does not persist into the new wallet.
- Delete-from-Wallets still switches to that wallet, then opens Management with `openDelete`.
- Selecting the already-active wallet is a no-op.

Out of scope: implementing those contracts.

---

## WSW-02 Session context and desired rail scopes

Implement reconciler step 1 only: `readWalletSessionContext`, `desiredRailScopes`, `isRailDesired`. Pure modules and table tests. No behaviour change.

Include Bark. Decide and write down whether Lightning honours `isMainnetAccessEnabled`. Today Arkade does and Lightning does not.

Done when the table tests in the reconciler note pass, including lab, regtest, late store hydration, and each feature flag.

---

## WSW-03 Active dashboard scopes and publish helpers

Implement dashboard-scope step 1. One module holds the active on-chain, Lightning, Arkade, and Bark scopes and the `publishIfActive*` helpers. Collapse `ArkadeWalletScope` into `ArkadeRailScope`. Add a Bark rail scope; Bark load today stores `networkMode` only.

Point `localDescriptorScopeMatchesRemote` at the shared equality helper. Do not migrate publish sites yet.

---

## WSW-04 Publish sites and scoped snapshots

Implement dashboard-scope steps 2 and 3.

- Publishers take an operation scope and go through `publishIfActive*`.
- Persistence uses the operation scope only.
- Load and sync snapshots store the scope they belong to. `loaded` is true only when that scope is the active scope.
- Delete the wallet-id-only checks and detach helpers that those steps name, including the Bark equivalents.

The descriptor-switch case is required: same `walletId`, new network or address type, previous balance must not remain.

---

## WSW-05 Rail reconciler replaces feature-activation hooks

Implement reconciler step 2. Start the reconciler from `AppInitializer`. Delete `useRailLoadsOnFeatureActivation` and port its tests.

In this ticket the reconciler only handles transitions that today have no handler: feature on, feature off, and late hydration. Existing unlock, network-switch, and wallet-switch triggers stay until WSW-06.

---

## WSW-06 Move rail triggers; commit dashboard scope

Implement reconciler step 3 and dashboard-scope step 4 together.

- Unlock, network switch, wallet switch, create, import, delete, Lightning connection changes, and lock stop starting or stopping rails by hand.
- `commitActiveDashboardScope` replaces `releasePreviousWalletDashboardSession`.
- Wallet switch still keeps the current persist and lock behaviour. This ticket changes who tears rails down, not the product pipeline.
- Network switch keeps the explicit Arkade abort before `networkMode` commits.

After each moved trigger, existing lifecycle tests stay green, and a new test asserts the old direct rail start is gone.

---

## WSW-07 Queries read context and scope keys

Implement reconciler step 4 and dashboard-scope step 5 once, with one query-key format.

Dashboard hooks drop their own feature, network, and wallet-id gates. Query keys are scope keys. Drop `keepPreviousData` where it would show another scope. Hand-written query removals go away once the key change is enough.

---

## WSW-08 `WalletSession` Phase 1: session sync and export

Follow [wallet-session-migration.md](../../bitcoin-codex-crypto/docs/wallet-session-migration.md) Phase 1.

A session can open, sync, export, and `free` without reading or writing `ACTIVE_WALLET` or `ACCUMULATED_CHANGESET`. Native tests and a WASM boundary test cover that. The committed frontend wallet may keep using the global slot in this ticket.

This is the sidecar path later bumper work needs, and the persist path wallet switch needs.

---

## WSW-09 `WalletSession` Phase 2: committed wallet is a handle

`load_wallet` / `create_wallet` return or register a session. The frontend committed descriptor wallet uses that handle for load, sync, export, address, and send.

The implicit slot may remain as a compatibility shim until WSW-09*. New code must not add thread-local wallet state.

Done when unlock, network switch, send, and the mainnet probe still pass, and a test can hold a session while the previous global slot would have been overwritten.

---

## WSW-09* `WalletSession` Phase 3: remove the implicit slot (optional)

Follow [wallet-session-migration.md](../../bitcoin-codex-crypto/docs/wallet-session-migration.md) Phase 3. Take this ticket after WSW-09 when there is time. Completing it makes the slot migration whole: every committed-wallet export goes through an explicit session, and the worker no longer keeps a hidden current wallet.

Remove `ACTIVE_WALLET`, `ACTIVE_WALLET_NETWORK`, `ACTIVE_WALLET_GENERATION`, and `ACCUMULATED_CHANGESET`. Delete the Phase 2 compatibility shim, including global `load_wallet` / `create_wallet` / `export_changeset` paths that still assume one worker-wide wallet. Remaining `with_wallet` / `with_wallet_mut` callers move onto the session handle.

Lab PSBT descriptor thread-locals stay on their separate track unless a leftover lab export still reads the committed slot.

Done when a grep of `bitcoin-codex-crypto` finds no committed-wallet thread-locals, native wallet tests and the WASM boundary tests pass, and unlock, network switch, send, the current wallet-switch path, and the mainnet probe still pass. Rebuild WASM after the crate change.

WSW-10 and later do not wait for this ticket. If it slips, the Phase 2 handle is enough for wallet-switch product work.

---

## WSW-10 Wallet switch persists the outgoing descriptor

First product ticket. Unlocked wallet switch wraps up on-chain load and save, exports the outgoing changeset, and persists it under the outgoing wallet’s descriptor key. Skip that save on on-chain `sync-error`, matching LIFE-ONC-GUARD-02.

A failed persist does not change `activeWalletId`. In-flight Esplora work for the outgoing wallet is detached the same way network switch detaches it.

This ticket may still lock and bootstrap. The save is the invariant.

---

## WSW-11 Wallet switch loads the next wallet and stays unlocked

When the secrets session is live, wallet switch loads the target descriptor wallet, commits it, hydrates the dashboard from BDK, and starts background Esplora. It does not call store-only `lockWallet()`.

Route the transition through LockLifecycle so `walletStatus` and the lock phase cannot disagree. Rails start because the reconciler sees the new unlocked context.

Locked switch stays preference-only, as WSW-01 specifies.

---

## WSW-12 Wallet switch queue, abort, placeholders, shared mutation

Give wallet switch the same overlap rules network switch already has:

- One switch at a time, shared by the header drawer and the Wallets page.
- A newer switch aborts the previous one. The aborted switch does not commit.
- Dashboard placeholders belong to the switch that started them.
- Phase copy covers save, load, and background sync.
- `WalletsPage` and `WalletLayout` call one mutation. Delete-intent still switches, then opens Management.

Reuse the descriptor-switch queue where the abort and persist rules match. Do not invent a second writer-lock story.

---

## WSW-13 Locked, near-zero, overlap, and delete-intent switch paths

Finish the WSW-01 contracts that WSW-10 to WSW-12 leave open:

- Locked switch, including a later unlock onto the new wallet.
- Near-zero switch from a wallet route, without leaving the Unlocking spinner up.
- Re-selecting the committed wallet while a switch runs.
- Delete-intent after a failed switch does not open Management on the wrong wallet.
- Existing unlock, network-switch, create, import, and Arkade wallet-switch tests stay green.

No new Playwright path unless an existing E2E helper cannot reach the drawer switch. Prefer lifecycle and component tests.

---

## Deferred

These stay out of the wallet-switch sequence unless a later bug forces them in.

| Item | Why it waits |
|------|----------------|
| ISM-12 switch machine | Optional after WSW-12. The product pipeline should exist before it is rewritten as XState. |
| ISM-02 rail load / sync / save machines | Current orchestrators already own those phases. Reconciler work does not depend on rewriting them. |
| Vault-key persistence, option A | Independent security and performance work. Needs an explicit review. |
| Persistence commands and per-record secrets, options B and C | After the vault key, if still wanted. |
| Crypto-owned descriptor spends | After WSW-09, or after WSW-09* if that optional ticket landed. Bumper signing, not multi-wallet UX. |
| Generation counters to `AbortController` | Late-result hygiene. Scope guards cover the wallet-switch publish case. |
| Related problem B leftover save audit | Lightning connection commands already apply inside CAS. Audit other saves only if a switch bug shows a memory-built write. |

Related problem A in the reconciler note is already fixed.

---

## Suggested pull requests

Keep each ticket reviewable. A reasonable grouping if a ticket is too small on its own:

1. WSW-01
2. WSW-02 + WSW-03
3. WSW-04
4. WSW-05
5. WSW-06
6. WSW-07
7. WSW-08
8. WSW-09
9. WSW-09*, if there is time
10. WSW-10
11. WSW-11
12. WSW-12 + WSW-13

Do not combine the frontend session cleanup, the WASM session migration, and the wallet-switch product tickets in one pull request.
