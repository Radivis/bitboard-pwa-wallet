# Arkade persistence

Arkade (VTXO / offchain) is a **separate rail** from on-chain BDK. Balance and history come from the Ark operator and `bitcoin-codex-arkade` WASM — not from `descriptorWallets[].changeSet`.

For the wallet model and balance buckets, see [arkade wallet model](../arkade-bitcoin-codex-model.md). For save/sync orchestration, see [wallet rail lifecycle](../wallet-rail-lifecycle.md#arkade-rail).

## Encrypted payload (`wallet_secrets`)

Each Ark Service Provider (ASP) is one row in `WalletSecretsPayload.arkadeAccounts`:

```typescript
interface StoredArkadeAccount {
  id: string
  label: string
  networkMode: ArkadeSupportedNetworkMode
  operatorUrl: string
  delegatorUrl?: string
  operatorSignerPkHex: string      // canonical from operator getInfo
  createdAt: string
  lastSessionOpenedAt?: string
  lastSuccessfulOperatorSyncAt?: string
  sdkPersistenceJson?: string      // full BitboardArkadePersistence envelope
}
```

`activeArkadeAccountIdByNetwork` selects which Arkade account is active per live network (`mainnet`, `signet`, `mutinynet`).

v0.3.6 moved historical Arkade `signet` accounts to `mutinynet` but left `operatorUrl` on `/api/arkade/operator/signet`, which then forwarded to public Signet. The wallet migration `mutinynet-arkade-operator-url-repair` rewrites that proxy path to `/api/arkade/operator/mutinynet` for accounts already labeled `mutinynet`. The original `signet-network-split` migration does the same rewrite when it moves an account. Public Signet accounts, any other operator URL, and `sdkPersistenceJson` are left unchanged.

The on-chain repair migration `signet-mutinynet-chain-repair` (see [`descriptor-wallet-switching.md`](../descriptor-wallet-switching.md#signet-and-mutinynet-share-a-genesis-block)) drops only descriptor rows; it does not inspect or change Arkade accounts. **Known gap:** an Arkade account created on public Signet by a pre-release build and then relabeled `mutinynet` by v0.3.6 keeps public Signet state under the Mutinynet label. Follow-up: a runtime check that compares the account's `operatorSignerPkHex` with the live operator's signer key and flags a mismatch instead of opening the session.

**Size limit:** `sdkPersistenceJson` must not exceed 10 MB UTF-8 (`ARKADE_SDK_PERSISTENCE_JSON_MAX_BYTES` in `arkade-sdk-persistence-types.ts`).

## Rust persistence envelope (`bitcoin-codex-arkade`)

File: `bitcoin-codex-arkade/src/persistence.rs`

| Type | Purpose |
|------|---------|
| `BitboardArkadePersistence` | Top-level JSON envelope (`version`, `engine`, `operator_identity`, `autonomous_mode`, `wallet_db`) |
| `WalletDbSnapshot` | Boarding outputs, secret keys, VTXO snapshot, exit watches, host-tx observations, VTXO exit records, operator trust |
| `OffchainVtxoSnapshot` | VTXO list + unilateral exit materials map (keyed by host tx) |
| `JsonPersistenceDb` | In-memory mutex-backed DB. A boarding row stores the owner, exit delay, and address for the current operator signer. Rows whose address is another signer's script are dropped on load. The SDK watch rebuilds those scripts from live operator info; the snapshot does not store a signer. |

**Current version:** `BITBOARD_ARKADE_PERSISTENCE_VERSION = 12`

`BitboardArkadePersistence::parse_import()` accepts versions 3–12. Published 0.3.3 wallets used v3; missing fields default. Leftover v4–v11 blobs deserialize as the current types (`vtxo_exit_records` empty until v3-style heal: pending unilateral deductions → `tagged`, snapshot `is_unrolled && !is_spent` → `unrolled`). Extra `unilateral_exit_watches` keys are ignored (never published; not healed). v11 `unilateral_exit_materials_by_leaf_tx` still imports via serde alias. Unsupported or corrupt blobs start from an empty `wallet_db` on session open. `autonomous_mode` (default **false**) is a per-ASP trust posture on the envelope: when true, session open uses `cached_operator_info` and does not call the operator.

### Offchain receive cursor

`wallet_db.offchain_next_derivation_index` is a **single scalar** — the next index to assign on reveal. The main thread may read this field (via `parseArkadeSdkPersistenceJson`) to merge monotonic receive indices without decrypting the full blob on every operation.

Do **not** persist arrays of derivation indices in `sdkPersistenceJson`; that pattern bloated encrypted secrets and caused failed writes.

## Worker persistence flow

```mermaid
sequenceDiagram
  participant Main
  participant AW as arkade.worker
  participant EW as encryption.worker
  participant DB as wallet_secrets

  Main->>AW: open session (encrypted payload via channel)
  AW->>EW: decrypt sdkPersistenceJson
  AW->>AW: load into JsonPersistenceDb

  Note over AW: operator sync / RPCs mutate in-memory DB

  AW->>AW: arkade_export_persistence_json()
  AW->>EW: encrypt updated payload
  AW->>Main: EncryptedWalletSecretsHost (ciphertext only)
  Main->>DB: CAS write sdkPersistenceJson on account row
```

Key modules:

| Module | Role |
|--------|------|
| `frontend/src/workers/arkade.worker.ts` | Session, export, flush after mutating calls |
| `frontend/src/workers/arkade-persistence-channel.ts` | Worker ↔ encryption channel |
| `frontend/src/lib/arkade/arkade-encrypted-persistence-manager.ts` | Channel setup coordination |
| `frontend/src/lib/arkade/arkade-sdk-persistence.ts` | Merge helpers, export/import |
| `frontend/src/lib/arkade/arkade-payload-merge.ts` | Monotonic index merge on save |
| `frontend/src/lib/arkade/arkade-persistence-store-sync.ts` | Sync persisted state with UI store |

Main thread code (`EncryptedWalletSecretsHost`) handles **ciphertext only** — plaintext `sdkPersistenceJson` stays in the arkade worker.

## Zustand and UI state

| Store | Persisted? | Contents |
|-------|------------|----------|
| `walletStore` (Arkade fields) | No | Transient dashboard: balance, payments, receive address |
| Unilateral-exit job/prefs/failure caches | Session only | Hydrated from `unilateral_exit_frontend` in `sdkPersistenceJson` |
| `unilateralExitControlStore` | No | Selection, graph epoch (memory only) |

Unilateral-exit WASM fields (`unilateral_exit_materials_by_host_tx`, watches, host-tx observations, `vtxo_exit_records`, step wait, pending deductions, `unilateral_exit_frontend`) are documented in [unilateral-exit.md](unilateral-exit.md).

## Versioning summary

| Layer | Version mechanism |
|-------|-------------------|
| `BitboardArkadePersistence.version` | Rust constant (12); `parse_import` accepts 3–12 (0.3.3 was v3) |
| Account metadata | `lastSuccessfulOperatorSyncAt` mirrors on-chain `lastSuccessfulEsploraSyncAt` semantics |
| Frontend merge | `arkade-payload-merge.ts` ensures receive index only increases |
