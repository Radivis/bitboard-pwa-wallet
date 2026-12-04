# Application Architecture

## Tech Stack

Bitcoin Codex is a PWA using the following technologies

### Frontend / UI
Language: TypeScript
Build system: Vite
PWA building: vite-plugin-pwa
Framework: React
API handling & data fetching: TanStack Query
Routing: TanStack Route
Global state: TanStack Query for async / worker / DB–backed data; Zustand for UI-only state (see [Client state: TanStack Query and Zustand](#client-state-tanstack-query-and-zustand) and [Choosing the client state tool](#choosing-the-client-state-tool))
Styling: Tailwind CSS + shadcn/ui
Animation: Motion
Crypto integration: Web workers for WASM
Unit tests: Vitest
Component tests: React Testing Library
End to end tests: Playwright

### Backend / Crypto
Language: Rust → WASM (via wasm-bindgen)
Off-main-thread execution: Web Workers (with Comlink for RPC-like interface)
Database: Sqlite via OPFS and wa-sqlite + AccessHandlePoolVFS (with encryption for sensitive data)
Query builder and schema migrations: Kysely (`Migrator`, tracked in `schema_migrations` per database file)
Encryption: AES-256-GCM + Argon2id (via argon2 Rust crate)
Crypto primitives: BDK (Bitcoin) + LDK (Lightning) via WASM bindings
Key generation: Web Crypto API (crypto.getRandomValues)
Blockchain API: Esplora (light client sync for on-chain)
Lightning node: raw `lightning` crate (rust-lightning) compiled to WASM via `bitboard-lightning` crate
Regtest E2E: [arkade-regtest](https://github.com/ArkLabsHQ/arkade-regtest) submodule (`regtest/`), Esplora `http://localhost:7030/api`, arkd `http://localhost:7070`
Regtest / Signet / Testnet mode: Built-in via BDK configs

---

## Data and control flow

### Wallet flow

UI (React routes) → Zustand stores (`cryptoStore`, `walletStore`) → `getCryptoWorker()` (Comlink proxy) → `crypto.worker.ts` → WASM `bitboard_crypto` (thread-local wallet state). Sync and broadcast hit Esplora from inside WASM via `EsploraClient` and `WasmSleeper`.

### Persistence flow

UI / stores → `@/db` (hooks, `wallet-persistence`, `database`, `lab-database`) → SQLite (OPFS) via Kysely. Key derivation and AES-GCM run in the **encryption worker**. `encryption.ts` delegates `encryptData` and `decryptData` to `getEncryptionWorker()`. The preferred path keeps plaintext in that worker or on the secrets channel. `decryptData` is still callable from the main thread, and the payload transforms listed in [SECURITY.md](SECURITY.md) use it. The db layer depends only on the encryption worker for encryption (not the crypto worker).

### Lab flow

UI reads lab chain state from TanStack Query (`['lab','chainState']`); mutations and hydrate go through **`runLabOp`** → `getLabWorker()` → `lab.worker.ts` (in-memory `LabState` plus WASM). Worker state is loaded from SQLite only (never from a stale UI snapshot). For “send from wallet in lab”: `runLabOp` wraps `initLabWorkerWithState` → `prepareLabWalletTransaction` → `buildAndSignLabTransaction` → `addSignedTransactionToMempool` → `persistLabState` → `setQueryData`. Persistence uses `lab-factory` and `getLabDatabase()` on the main thread.

### Esplora

For **mainnet**, **testnet**, and **signet**, default and [whitelisted](frontend/src/lib/esplora/esplora-service-whitelist.ts) public Esplora bases are resolved to same-origin paths **`/api/esplora/{providerId}/{network}/…`**. Provider slugs include **`default`**, **`blockstream`**, and **`legacy`**. The **`legacy`** provider targets **testnet3** (Blockstream `/testnet/api`) and **standard signet** on mempool.space, whereas **`default`** uses **testnet4** and Mutinynet for signet. In development, `frontend/vite.config.ts` proxies those paths via `esploraViteProxyEntries()`. On **Vercel**, serverless handlers under `frontend/api/esplora/` forward only allowlisted upstreams so the browser avoids third-party CORS. **[Test faucets](frontend/src/lib/faucet/faucet-definitions.ts)** (testnet/signet flows) use the same pattern via **`/api/faucet/{faucetId}/…`**, implemented in `frontend/api/faucet/` (and a matching Vite dev proxy). **LNURL-pay** resolution tries a direct browser fetch to the decoded HTTPS LNURL URL first; on network/CORS failure it falls back to **`/api/lnurl/fetch?url=…`** (Vercel handler in `frontend/api/lnurl/`, Vite dev middleware in `lnurl-vite-dev-proxy-plugin.ts`). HTTPS-only upstream URLs with SSRF guards; Lightning addresses continue to use Alby’s proxy via `@getalby/lightning-tools`. **Custom** Esplora URLs that are not on the whitelist still call the host directly; Settings shows a warning for those. **Regtest** continues to use `http://localhost:3002` (or a custom URL) without this proxy.

### Component diagram

```mermaid
flowchart TB
  subgraph ui [UI Layer]
    Routes[React Routes]
    Stores[Zustand Stores]
  end
  subgraph workers [Workers]
    CryptoWorker[crypto.worker]
    LabWorker[lab.worker]
    EncryptionWorker[encryption.worker]
  end
  subgraph rust [Rust WASM]
    WasmPkg[bitboard_crypto]
    EncryptionWasm[bitboard_encryption]
    LightningWasm[bitboard_lightning]
  end
  subgraph persistence [Persistence]
    Db[frontend/src/db]
    SQLite[(SQLite OPFS)]
  end
  subgraph external [External]
    Esplora[Esplora API]
  end
  Routes --> Stores
  Stores --> CryptoWorker
  Stores --> LabWorker
  CryptoWorker --> WasmPkg
  CryptoWorker --> LightningWasm
  LabWorker --> WasmPkg
  EncryptionWorker --> EncryptionWasm
  Db --> SQLite
  Db -->|"encrypt/decrypt"| EncryptionWorker
  Stores --> Db
  LabWorker -->|"state load/save via main"| Db
  WasmPkg -->|"sync broadcast"| Esplora
```

---

## Client state: TanStack Query and Zustand

**Principle:** **TanStack Query is the primary tool for state that is produced or consumed through asynchronous pipelines**—especially anything that touches **Web Workers**, **WASM**, or **SQLite**. It models loading/error/success, serializes work through mutations and queries, and gives a single cache (`queryClient`) that stays aligned with persisted data when updates run **after** `await persist…` in the mutation function.

**Zustand is for UI and session concerns that do not duplicate worker- or DB-backed domain data.** Examples: theme, modal open/closed, current wizard step, form drafts that are not yet committed, or ephemeral UI flags. If a value can diverge from “what the worker or DB says” because it was updated from another source, it does not belong in Zustand alone—put the source of truth in TanStack Query (or derive from it) and keep Zustand out of that path.

**Why:** Mixing Zustand (or ad hoc React state) with TanStack Query for the **same** logical data creates sync bugs: the UI may read a stale cache or store while a mutation has already persisted to SQLite, or two writers may race. Lab chain state is the reference pattern: **`runLabOp`** + worker + **`persistLabState`**, then **`setQueryData`**; never push a React/Zustand snapshot into the worker as authority.

**Component `useState`:** Fine for strictly local UI (e.g. which accordion is open). Avoid mirroring server/worker/DB entities in component state when those entities are also in Query or Zustand—pick one source of truth per entity.

### Choosing the client state tool

Pick the tool from what the value is. One fact has one home. This is demonstrated via the example of the introduction guide completion check.

**TanStack Query** holds a value that is fetched or saved through HTTP, a worker, or SQLite and can be in flight again. The query key identifies the attempt, so a later attempt replaces an earlier one. The introduction-completion read is this: `useGuideCompletedAt`.

**Zustand** holds a UI or session fact that several places publish and that is not itself the database row. Theme, an open modal, and a wizard step are this. The SqliteStorage banner is this too. The startup health check, a failed introduction read, and a failed "Let's go" save each publish one conclusion, and that conclusion stays up after `/` has navigated away.

**A plain transition function** holds a handful of phases, with no timers, child actors, or retries. `transitionSqliteStorageAvailability` is this. The wallet-database file check is the latest `AbortSignal`. A new failure report or an introduction read aborts the previous one, and a late result is not applied. A second consumer of the file-exists result would make the probe a query, and the transition would record the query's outcome.

**XState** holds a long-running workflow with cancellation, delays, and more than one actor. Unilateral exit is the bar: a job machine, per-VTXO children, hydrate, and `after` delays. See `.cursor/rules/unilateral-exit-xstate.mdc`. A banner stays a transition function.

**Wallet-rail orchestrators** already own lock, load, and sync in `frontend/src/lib/wallet/lifecycle/`. Their phase stays in the orchestrator. Query runs the async work. A new feature on that path joins the orchestrator.

**SqliteStorage, worked example.** Query holds the guide row (`useGuideCompletedAt`). Zustand holds the banner conclusion (`useSqliteStorageAvailabilityStore`). `transitionSqliteStorageAvailability` holds the phases. The file check applies its result only while its `AbortSignal` is still current.

### Wallet lifecycle orchestrators

**Lock/unlock** and **per-rail load, sync, and save** (on-chain, Lightning, Arkade) live in `frontend/src/lib/wallet/lifecycle/`. Orchestrators own phase transitions and expose `get*Snapshot` + `subscribe*`; they drive TanStack Query `enabled` / `queryFn` for async work but **do not** store phase in Query cache or Zustand.

**Routing:** Rail lifecycles are route-independent. Wallet hydration (near-zero session restore + bootstrap load) may **start** only for operations that need a secrets session: the `/wallet/*` secrets gate, or action-gated unlock (`ensureWalletUnlockedForAction` / `useRequireUnlockedWallet`) on Settings, Lab, and similar. Opening Start, Guides, Library, Lab, or Settings does **not** restore the session by itself. Post-lock redirect to Start is kept for privacy. See [Route independence and wallet hydration](../docs/wallet-rail-lifecycle.md#route-independence-and-wallet-hydration).

**React integration (L5):** thin subscription hooks in `frontend/src/hooks/` wrap orchestrators with `useSyncExternalStore` — one hook per state machine plus per-rail aggregates and selectors (e.g. `useIsArkadeSessionReady()`). See [docs/wallet-rail-lifecycle.md](../docs/wallet-rail-lifecycle.md#react-lifecycle-hooks).

Test contracts: [doc/features/wallet-lifecycle.yaml](features/wallet-lifecycle.yaml). L1–L5 complete.

---

## Boundaries and responsibilities

### Crypto (Rust) — layers

The `crypto` crate is structured in three conceptual layers:

- **Pure / no I/O:** `mnemonic`, `descriptors`, `types`, `transaction`, `wallet`, and largely `lab_psbt`. Used only from `lib.rs` or internal tests. No network or host calls.
- **I/O:** `esplora` (network via `EsploraClient`). Browser retry waits use `bitboard-wasm-sleep` through Esplora's default sleeper. These modules perform or facilitate out-of-process communication.
- **WASM boundary / glue:** All public JS-facing API lives in `crypto/src/lib.rs` (mnemonic, descriptors, wallet create/load, sync, transaction build/sign, lab build/sign). `crypto/src/lab.rs` also exposes many `#[wasm_bindgen]` functions used by the lab worker (mining, tx build/sign, block effects, keypair, address validation). Key derivation (Argon2) is in the separate **bitboard-encryption** crate and used only by the encryption worker.

Wallet state lives in **thread-local** `ACTIVE_WALLET` and related `RefCell`s in WASM; a single crypto worker holds one logical wallet. Lab-related descriptors are copied into `EXTERNAL_DESCRIPTOR_FOR_LAB` / `INTERNAL_DESCRIPTOR_FOR_LAB` when the wallet is created or loaded.

### On-chain sends: `nLockTime` and fee sniping (design choice)

**Context:** BDK’s default transaction build uses the wallet’s synced chain tip to set a **non-zero** `nLockTime`. That follows common “fee sniping” guidance: tying the spend to the current best height (or a derived lock time) is meant to make certain reorg-based games marginally less attractive.

**Bitboard’s policy:** In `prepare_onchain_send` (`crypto/src/transaction.rs`), the app **overrides** that default with **`nLockTime = 0`** (via BDK’s `nlocktime(…::ZERO)` on the `TxBuilder`).

**Why:** A non-zero lock time means acceptance by the network depends on the **view of chain height** at the moment a node checks whether the transaction is **final**. Any mismatch (sync height vs. the node that handles broadcast, or timing right after a block) can surface as a rejected broadcast (for example Bitcoin Core’s **RPC `sendrawtransaction` error -26, “non-final”**). `nLockTime = 0` is always final under standard finality rules, so broadcasts are **robust** across Esplora sync, PWA, and regtest/CI.

**Trade-off:** We give up BDK’s **default** tip-based `nLockTime` and the extra bit of **theoretical** fee-sniping resistance that comes with it. For typical self-custody retail use, that is an intentional product choice: **reliable send** and predictable behavior matter more than that marginal effect. Wallets that always use `nLockTime = 0` are common for the same reason.

**Scope:** This applies to **on-chain** sends built through `prepare_onchain_send` in the `crypto` crate. Lab and other code paths that build transactions separately are not automatically covered by this section; call sites should document their own lock-time policy if it differs.

### Workers

- **crypto-api** (`frontend/src/workers/crypto-api.ts`): Type-only; defines the `CryptoService` interface. Implementation is in `crypto.worker.ts`, which loads the WASM once and forwards every method to the WASM module. State lives **inside WASM** (thread-locals).
- **lab.worker** (`frontend/src/workers/lab.worker.ts`): Own in-memory `LabState` (blocks, utxos, addresses, mempool, etc.). Loads the **same** WASM (`@/wasm-pkg/bitboard_crypto`) for `lab_*` functions (mine block, build/sign tx, block effects, keypair). It does **not** call the crypto worker; the **main thread** calls both workers when doing “wallet send in lab” (see `useSendMutations.ts` and lab-api’s `prepareLabWalletTransaction` / `addSignedTransactionToMempool`).

So: **two workers each load the same wallet WASM** (crypto and lab; two instances). The **encryption worker** loads only the WASM in `wasm-pkg/bitboard_encryption/` (Argon2id KDF) and performs AES-GCM encrypt/decrypt using Web Crypto in the worker. Derived encryption keys live in that worker. It has no wallet or Bitcoin code. Wallet-backed lab sends rely on the **crypto** worker’s loaded wallet. That wallet is loaded from **public** descriptors and is watch-only until a sign call installs keys from the mnemonic and removes them from the wallet before returning. Comlink passes only serializable data; lab state is sent in/out via `loadState` / `getStateSnapshot`; persistence is done on the main thread via `lab-factory.ts` and `getLabDatabase()`.

### Persistence

- **DB:** `frontend/src/db`: `database.ts` / `lab-database.ts`, schema, Kysely, storage adapter (OPFS). The app uses **two** SQLite files in OPFS (`bitboard-wallet` and `bitboard-lab`), each opened via `kysely-wasqlite-worker`. Wallet metadata is in the `wallets` table; sensitive payload in `wallet_secrets` (encrypted).
- **SQLite migrations:** All schema changes must go through **Kysely’s `Migrator`** (`frontend/src/db/migrations/`). Each database file has its own migration history in `schema_migrations` and a lock table `schema_migrations_lock` (required by Kysely). Add new migration modules under `frontend/src/db/migrations/wallet/` or `frontend/src/db/migrations/lab/` with an **ISO 8601 date-time prefix** in the filename (lexicographic order defines run order), register them in `wallet-migration-provider.ts` or `lab-migration-provider.ts`, and run them via `runWalletMigrations` / `runLabMigrations`. Do **not** ship ad-hoc DDL in `database.ts` or `lab-database.ts`. Do **not** edit migration files that have already been released; add a new forward migration instead. Wallet migrations typically omit `down` when rollback would be unsafe. **Wallet** migrations are retried a few times with a short delay (intermittent OPFS/worker errors); if they still fail, a JSON diagnostic is written to OPFS as `wallet-schema-migration-failure.json` (best effort) before the error propagates. **Lab** migrations use the same retry pattern but do not write that report (lab state can be reset).
- **Encryption:** `encryption.ts` delegates to `getEncryptionWorker()` for `encryptData` and `decryptData`; the worker performs Argon2id KDF (WASM in `wasm-pkg/bitboard_encryption/`) and AES-GCM via Web Crypto. **Persistence depends only on the encryption worker** for key derivation and symmetric encrypt/decrypt. The main thread can still call `decryptData`; the flows that do are listed in [SECURITY.md](SECURITY.md).
- **Sensitive data:** The mnemonic and the wallet payload live in `WalletSecrets`, in separate ciphertexts, encrypted at rest in `wallet_secrets`. After the `public-payload-descriptors` migration, descriptor strings in the payload are public (xpub with key origin and checksum). The mnemonic is what spends. Loading, syncing, switching, and drafting do not decrypt it. On-chain signing decrypts it in the crypto worker for that call and removes the keys from the wallet afterwards. Lab DB stores WIFs in `lab_addresses` (lab-only, not production keys). Secrets are not logged.

---

## Dependencies and coupling

### Dependency directions

- **UI / routes** → stores, db (hooks, persistence), workers (via stores).
- **Stores** → worker factories (`getCryptoWorker`, `getLabWorker`), db (e.g. `sqliteStorage`, `walletStore`).
- **db** → `getEncryptionWorker()` from `encryption.ts` (encrypt, session-open checks, near-zero unwrap). The page worker API does not return arbitrary plaintext or raw key bytes. `lab-factory` (main thread) → `getLabDatabase`, `ensureLabMigrated`.
- **Workers** → WASM only; no worker imports from `@/db` or from the other worker.

### Circular dependencies

There is **no** strict cycle: db → encryption worker (for encrypt/decrypt and KDF); workers do not import db or each other. Lab state is loaded/saved from the **main thread** in lab-factory, not from inside the lab worker.

### Notable coupling

- **Persistence → encryption worker:** The db layer uses `getEncryptionWorker()` from `encryption.ts` (`encryptData`, `sessionOpensCiphertext`, `unwrapNearZeroSessionSecret`). Key derivation and AES-GCM encrypt/decrypt run in the encryption worker (WASM Argon2 in `wasm-pkg/bitboard_encryption/` plus Web Crypto in the worker); it has no wallet or Bitcoin code. Generic `decryptData` is not on the page-facing worker API.
- **Duplicate WASM load:** Two workers (crypto and lab) each instantiate `@/wasm-pkg/bitboard_crypto`. This is acceptable (separate processes, no shared mutable state) but should be kept in mind—there is no single shared WASM instance.
- **Lab vs wallet types:** `lab-api` and `crypto-types` are separate; `TransactionDetails` (crypto) and lab’s tx details are different types. No circular type dependency; wallet and lab have separate type surfaces.

### Who may import whom

- **db** may import the encryption worker factory for encryption (`encryption.ts`: encryptData, sessionOpensCiphertext, unwrapNearZeroSessionSecret). It must not import a generic decrypt that returns payload plaintext.
- **Workers** must not import db or app stores.