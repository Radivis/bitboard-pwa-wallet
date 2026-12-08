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
Lightning node: raw `lightning` crate (rust-lightning) compiled to WASM via `bitcoin-codex-lightning` crate
Regtest E2E: [arkade-regtest](https://github.com/ArkLabsHQ/arkade-regtest) submodule (`regtest/`), Esplora `http://localhost:7030/api`, arkd `http://localhost:7070`
Regtest / Signet / Testnet mode: Built-in via BDK configs

---

## Data and control flow

### Wallet flow

UI (React routes) → Zustand stores (`cryptoStore`, `walletStore`) → `getCryptoWorker()` (Comlink proxy on a page `MessagePort` whose other end the encryption worker handed to the child) → `crypto.worker.ts` → WASM `bitcoin_codex_crypto` (thread-local wallet state). The encryption worker keeps the secrets port. Sync and broadcast hit Esplora from inside WASM via `EsploraClient` and `WasmSleeper`. See [Workers and channels](#workers-and-channels).

### Persistence flow

UI / stores → `@/db` (hooks, `wallet-persistence`, `database`, `lab-database`) → SQLite (OPFS) via Kysely. Key derivation and AES-GCM run in the **encryption worker**. `encryption.ts` calls `getEncryptionWorker()` for the page-facing methods on `EncryptionService` (`encryptData`, session checks, near-zero unwrap, mnemonic reveal, and re-encryption). Those methods do not return arbitrary payload plaintext. Crypto, Arkade, Bark, and Lightning decrypt over the secrets channel. See [Workers and channels](#workers-and-channels) and [SECURITY.md](SECURITY.md). The db layer depends only on the encryption worker for encryption (not the crypto worker).

### Lab flow

UI reads lab chain state from TanStack Query (`['lab','chainState']`); mutations and hydrate go through **`runLabOp`** → `getLabWorker()` → `lab.worker.ts` (in-memory `LabState` plus WASM). Worker state is loaded from SQLite only (never from a stale UI snapshot). For “send from wallet in lab”: `runLabOp` wraps `initLabWorkerWithState` → `prepareLabWalletTransaction` → `buildAndSignLabTransaction` → `addSignedTransactionToMempool` → `persistLabState` → `setQueryData`. Persistence uses `lab-factory` and `getLabDatabase()` on the main thread.

### Esplora

For **mainnet**, **testnet**, and **signet**, default and [whitelisted](frontend/src/lib/esplora/esplora-service-whitelist.ts) public Esplora bases are resolved to same-origin paths **`/api/esplora/{providerId}/{network}/…`**. Provider slugs include **`default`**, **`blockstream`**, and **`legacy`**. The **`legacy`** provider targets **testnet3** (Blockstream `/testnet/api`) and **standard signet** on mempool.space, whereas **`default`** uses **testnet4** and Mutinynet for signet. In development, `frontend/vite.config.ts` proxies those paths via `esploraViteProxyEntries()`. On **Vercel**, serverless handlers under `frontend/api/esplora/` forward only allowlisted upstreams so the browser avoids third-party CORS. **[Test faucets](frontend/src/lib/faucet/faucet-definitions.ts)** (testnet/signet flows) use the same pattern via **`/api/faucet/{faucetId}/…`**, implemented in `frontend/api/faucet/` (and a matching Vite dev proxy). **LNURL-pay** resolution tries a direct browser fetch to the decoded HTTPS LNURL URL first; on network/CORS failure it falls back to **`/api/lnurl/fetch?url=…`** (Vercel handler in `frontend/api/lnurl/`, Vite dev middleware in `lnurl-vite-dev-proxy-plugin.ts`). HTTPS-only upstream URLs with SSRF guards; Lightning addresses continue to use Alby’s proxy via `@getalby/lightning-tools`. **Custom** Esplora URLs that are not on the whitelist still call the host directly; Settings shows a warning for those. **Regtest** continues to use `http://localhost:3002` (or a custom URL) without this proxy.

### Component diagram

The page owns the encryption worker and the lab worker. The encryption worker owns the four rail workers. Each rail worker has a public API port (the page’s Comlink proxy) and a secrets port (plaintext decrypt and encrypt). Lab has neither secrets port nor rail parent.

```mermaid
flowchart TB
  subgraph page [Page]
    Routes[React routes and stores]
    Db[frontend/src/db]
  end
  Enc[encryption worker]
  Lab[lab worker]
  Crypto[crypto worker]
  Arkade[arkade worker]
  Bark[bark worker]
  Lightning[lightning worker]
  Routes -->|"Comlink on the worker global"| Enc
  Routes -->|"Comlink on the worker global"| Lab
  Routes -->|"public API port"| Crypto
  Routes -->|"public API port"| Arkade
  Routes -->|"public API port"| Bark
  Routes -->|"public API port"| Lightning
  Enc -->|"spawns, secrets port"| Crypto
  Enc -->|"spawns, secrets port"| Arkade
  Enc -->|"spawns, secrets port"| Bark
  Enc -->|"spawns, secrets port"| Lightning
  Db -->|"page API: encrypt, checks, unwrap"| Enc
  Crypto -->|"ciphertext blobs"| Db
  Arkade -->|"ciphertext host"| Db
  Bark -->|"ciphertext host"| Db
  Lightning -->|"ciphertext host"| Db
  Lab -->|"state load and save via main"| Db
```

---

## Workers and channels

### Two ownership kinds

**Page-owned workers.** The page constructs the `Worker` and Comlink talks to `expose()` on that worker’s global scope.

- **Encryption worker** (`frontend/src/workers/encryption.worker.ts`). `main.tsx` imports `encryption-worker-bootstrap.ts`, which registers the constructor. `getEncryptionWorker()` in `encryption-factory.ts` calls that constructor and wraps the worker. The page-facing API is `EncryptionService`: session start and end, `encryptData`, ciphertext checks, near-zero unwrap, mnemonic reveal, split-secret re-encryption, backup-manifest sign and verify, and `attachPeerWorker` / `terminatePeerWorker`. It does not include `decrypt`, `decryptData`, `decryptDataWithPassword`, `deriveKeyBytes`, or `setSecretsPort`.
- **Lab worker** (`frontend/src/workers/lab.worker.ts`), spawned by `lab-factory.ts`. It has no secrets channel. Lab state is loaded and saved on the main thread.

**Hosted rail workers.** Crypto, Arkade, Bark, and Lightning (`HOSTED_PEER_KINDS` in `hosted-peer-kind.ts`). The page never receives their `Worker` object and never receives the secrets port.

### Attaching a rail worker

`createHostedPeerConnection` runs on the page:

1. It creates a `MessageChannel`.
2. It wraps port 2 as the Comlink proxy. Rail factories return that proxy. `cryptoStore` asks the factory on every call, because a retry replaces it.
3. It transfers port 1 to `encryptionWorker.attachPeerWorker(peer, pagePort)`.

The encryption worker (`openHostedPeer` in `connect-hosted-peer.ts`) then:

1. Spawns the child from a static `new Worker(new URL(...))` in `hosted-peer-spawn.ts`. The peer name is checked against `HOSTED_PEER_KINDS` before that switch runs.
2. Creates the **secrets** `MessageChannel`. It exposes `SecretsChannelService` on port 1 and transfers port 2 to the child. `decrypt` and `encrypt` on that service return plaintext. The service also has `beginSession`, `endSession`, and `isSessionActive`.
3. Posts `{ kind: 'peer-init', secretsPort, apiPort }` to the child. `apiPort` is the page port itself. Both ports are in the transfer list, so the encryption worker keeps only the secrets server end.
4. Waits for `{ kind: 'peer-ready' }` (30 seconds, or the child’s `error` event). `terminatePeerWorker` cancels that wait at once.

The child (`bindPeerPageEndpoint`) does not call `expose()` on `self`. The parent delivers `peer-init` on that global. On `peer-init` the child installs the secrets port as a Comlink client, exposes the public service on the API port with `setSecretsPort` removed, then posts `peer-ready`. When Vitest imports a rail worker module on the page, `bindPeerPageEndpoint` exposes the service on `window` for unit tests. In any other mode it throws, because Comlink's default endpoint answers any origin.

The page does not own the child's `Worker`, so it never receives the child's `error` events. After `peer-init` the child posts `{ kind: 'peer-error', message }` on the API port for each uncaught error (`peer-crash-report.ts`). Comlink ignores the message because it has no `id`. The page connection passes it, and any `messageerror` on that port, to the controller, which marks the worker `crashed`.

A page call travels page proxy → page port → child, without passing through the encryption worker. Calls made before `peer-ready` wait in the port's queue, and the queue moves with the port. A decrypt travels child secrets client → secrets port → encryption worker. The plaintext from `decrypt` stays on that path. Argon2id in the encryption worker therefore delays only secrets-channel calls, not other page-to-rail traffic.

```mermaid
flowchart LR
  Proxy[Page Comlink proxy]
  Child[rail worker]
  SecretsClient[secrets client]
  SecretsServer[secrets server port]
  Enc[encryption worker]
  Proxy ---|page port| Child
  Child --- SecretsClient
  SecretsClient --- SecretsServer
  SecretsServer --- Enc
```

### Why the page is not a secrets peer

A `MessagePort` the page creates and passes in can always be the page’s client. The encryption worker therefore creates the secrets channel itself and transfers the client end only through `Worker.postMessage` to a child it spawned. The page’s port is a different channel, and the child exposes only its public API on it.

### Retry, ready, and lock

If attach fails, the page port is gone with the failed child. The next `whenReady()` terminates that connection, including the factory's `onTerminate` resets, and creates a new connection with a new channel and proxy. Calls already made on the failed proxy are not answered. A late result from a terminated connection does not change the state of its replacement. A health-poll failure or a crash report marks the worker `crashed` and does not respawn it. The next successful poll sets it back to `healthy`. A crash report from a terminated connection is ignored. Attach failure does not start the health poll.

`ensureSecretsChannel()` does not create ports. It waits until the crypto worker is ready, then waits for Arkade, Bark, and Lightning only when those workers already exist.

Manual lock closes the Arkade and Bark sessions, which flush and then terminate those workers. It then terminates the crypto worker, ends the secrets session, terminates the Lightning worker, and clears the secrets-channel ready flags (`resetSecretsChannel`). The encryption worker keeps running. The next `get()` of a terminated rail worker attaches a new child and a new secrets port.

### Ciphertext host

Arkade, Bark, and Lightning also receive a main-thread DB callback, `setEncryptedWalletSecretsHost` (`encrypted-secrets-host-channel.ts`). That host reads ciphertext and compare-and-swaps the next ciphertext. It has no decrypt method. Crypto does not use this host: the page passes ciphertext blobs into crypto worker calls and writes the blobs the worker returns. SQLite itself runs in Kysely’s wa-sqlite worker.

### Vite constraint

The encryption worker’s module graph contains the four rail-worker URLs. The Arkade and Lightning bundles reach `encryption-factory.ts` through lifecycle and database imports. A `new Worker` of `encryption.worker.ts` in that factory is a cycle, and Vite rejects circular worker imports. The constructor stays in `encryption-worker-bootstrap.ts`, which only `main.tsx` imports. It is stored on the page under `Symbol.for('bitcoin-codex.encryptionWorkerConstructor')` because the dev server can load `encryption-factory` and `encryption-factory.ts` as two module instances. Both have to see the same constructor.

### Where the code lives

| Piece | File |
| --- | --- |
| Page constructor registration | `frontend/src/workers/encryption-worker-bootstrap.ts`, `encryption-factory.ts` |
| Page proxy and transfer of the public port | `frontend/src/workers/hosted-peer-connection.ts` |
| Spawn, secrets port, API port hand-off | `frontend/src/workers/connect-hosted-peer.ts`, `hosted-peer-spawn.ts` |
| Retry and health | `frontend/src/workers/rail-worker-controller.ts` |
| Child init | `frontend/src/workers/peer-page-endpoint.ts` |
| Child crash reports to the page | `frontend/src/workers/peer-crash-report.ts` |
| Secrets API | `frontend/src/workers/secrets-channel-types.ts`, `encryption-secrets-session-api.ts` |
| Wait until the secrets port is installed | `frontend/src/workers/secrets-channel.ts` |
| Ciphertext host | `frontend/src/workers/encrypted-secrets-host-channel.ts` |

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

The `bitcoin-codex-crypto` crate is structured in three conceptual layers:

- **Pure / no I/O:** `mnemonic`, `descriptors`, `types`, `transaction`, `wallet`, and largely `lab_psbt`. Used only from `lib.rs` or internal tests. No network or host calls.
- **I/O:** `esplora` (network via `EsploraClient`). Browser retry waits use `bitcoin-codex-wasm-sleep` through Esplora's default sleeper. These modules perform or facilitate out-of-process communication.
- **WASM boundary / glue:** All public JS-facing API lives in `bitcoin-codex-crypto/src/lib.rs` (mnemonic, descriptors, wallet create/load, sync, transaction build/sign, lab build/sign). `bitcoin-codex-crypto/src/lab.rs` also exposes many `#[wasm_bindgen]` functions used by the lab worker (mining, tx build/sign, block effects, keypair, address validation). Key derivation (Argon2) is in the separate **bitcoin-codex-encryption** crate and used only by the encryption worker.

Wallet state lives in **thread-local** `ACTIVE_WALLET` and related `RefCell`s in WASM; a single crypto worker holds one logical wallet. Lab-related descriptors are copied into `EXTERNAL_DESCRIPTOR_FOR_LAB` / `INTERNAL_DESCRIPTOR_FOR_LAB` when the wallet is created or loaded.

### On-chain sends: `nLockTime` and fee sniping (design choice)

**Context:** BDK’s default transaction build uses the wallet’s synced chain tip to set a **non-zero** `nLockTime`. That follows common “fee sniping” guidance: tying the spend to the current best height (or a derived lock time) is meant to make certain reorg-based games marginally less attractive.

**Bitcoin Codex’s policy:** In `prepare_onchain_send` (`bitcoin-codex-crypto/src/transaction.rs`), the app **overrides** that default with **`nLockTime = 0`** (via BDK’s `nlocktime(…::ZERO)` on the `TxBuilder`).

**Why:** A non-zero lock time means acceptance by the network depends on the **view of chain height** at the moment a node checks whether the transaction is **final**. Any mismatch (sync height vs. the node that handles broadcast, or timing right after a block) can surface as a rejected broadcast (for example Bitcoin Core’s **RPC `sendrawtransaction` error -26, “non-final”**). `nLockTime = 0` is always final under standard finality rules, so broadcasts are **robust** across Esplora sync, PWA, and regtest/CI.

**Trade-off:** We give up BDK’s **default** tip-based `nLockTime` and the extra bit of **theoretical** fee-sniping resistance that comes with it. For typical self-custody retail use, that is an intentional product choice: **reliable send** and predictable behavior matter more than that marginal effect. Wallets that always use `nLockTime = 0` are common for the same reason.

**Scope:** This applies to **on-chain** sends built through `prepare_onchain_send` in the `bitcoin-codex-crypto` crate. Lab and other code paths that build transactions separately are not automatically covered by this section; call sites should document their own lock-time policy if it differs.

### Workers

Spawn, ports, and the secrets channel are described in [Workers and channels](#workers-and-channels). This section is what each worker runs.

- **crypto-api** (`frontend/src/workers/crypto-api.ts`): Type-only; defines the `CryptoService` interface. Implementation is in `crypto.worker.ts`, which loads the WASM once and forwards every method to the WASM module. State lives **inside WASM** (thread-locals).
- **lab.worker** (`frontend/src/workers/lab.worker.ts`): Own in-memory `LabState` (blocks, utxos, addresses, mempool, etc.). Loads the **same** WASM (`@/wasm-pkg/bitcoin_codex_crypto`) for `lab_*` functions (mine block, build/sign tx, block effects, keypair). It does **not** call the crypto worker; the **main thread** calls both workers when doing “wallet send in lab” (see `useSendMutations.ts` and lab-api’s `prepareLabWalletTransaction` / `addSignedTransactionToMempool`).

**Crypto and lab each load their own copy of the wallet WASM.** The **encryption worker** loads only the WASM in `wasm-pkg/bitcoin_codex_encryption/` (Argon2id KDF) and performs AES-GCM encrypt/decrypt using Web Crypto in the worker. Derived encryption keys live in that worker. It has no wallet or Bitcoin code. Wallet-backed lab sends rely on the **crypto** worker’s loaded wallet. That wallet is loaded from **public** descriptors and is watch-only until a sign call installs keys from the mnemonic and removes them from the wallet before returning. Comlink passes only serializable data; lab state is sent in/out via `loadState` / `getStateSnapshot`; persistence is done on the main thread via `lab-factory.ts` and `getLabDatabase()`. Arkade and Bark load `bitcoin_codex_arkade` and `bitcoin_codex_bark`. The crypto worker also loads `bitcoin_codex_lightning`. The Lightning rail worker runs NWC from that worker and does not load that crate.

### Persistence

- **DB:** `frontend/src/db`: `database.ts` / `lab-database.ts`, schema, Kysely, storage adapter (OPFS). The app uses **two** SQLite files in OPFS (`bitboard-wallet` and `bitboard-lab`), each opened via `kysely-wasqlite-worker`. Wallet metadata is in the `wallets` table; sensitive payload in `wallet_secrets` (encrypted).
- **SQLite migrations:** All schema changes must go through **Kysely’s `Migrator`** (`frontend/src/db/migrations/`). Each database file has its own migration history in `schema_migrations` and a lock table `schema_migrations_lock` (required by Kysely). Add new migration modules under `frontend/src/db/migrations/wallet/` or `frontend/src/db/migrations/lab/` with an **ISO 8601 date-time prefix** in the filename (lexicographic order defines run order), register them in `wallet-migration-provider.ts` or `lab-migration-provider.ts`, and run them via `runWalletMigrations` / `runLabMigrations`. Do **not** ship ad-hoc DDL in `database.ts` or `lab-database.ts`. Do **not** edit migration files that have already been released; add a new forward migration instead. Wallet migrations typically omit `down` when rollback would be unsafe. **Wallet** migrations are retried a few times with a short delay (intermittent OPFS/worker errors); if they still fail, a JSON diagnostic is written to OPFS as `wallet-schema-migration-failure.json` (best effort) before the error propagates. **Lab** migrations use the same retry pattern but do not write that report (lab state can be reset).
- **Encryption:** `encryption.ts` calls `getEncryptionWorker()` for the page-facing `EncryptionService` methods. The worker performs Argon2id KDF (WASM in `wasm-pkg/bitcoin_codex_encryption/`) and AES-GCM via Web Crypto. **Persistence depends only on the encryption worker** for key derivation and symmetric encrypt/decrypt. Payload decrypt for the rail workers uses the secrets channel. The flows that still bring plaintext to the main thread are listed in [SECURITY.md](SECURITY.md).
- **Sensitive data:** The mnemonic and the wallet payload live in `WalletSecrets`, in separate ciphertexts, encrypted at rest in `wallet_secrets`. After the `public-payload-descriptors` migration, descriptor strings in the payload are public (xpub with key origin and checksum). The mnemonic is what spends. Loading, syncing, switching, and drafting do not decrypt it. On-chain signing decrypts it in the crypto worker for that call and removes the keys from the wallet afterwards. Lab DB stores WIFs in `lab_addresses` (lab-only, not production keys). Secrets are not logged.

---

## Dependencies and coupling

### Dependency directions

- **UI / routes** → stores, db (hooks, persistence), workers (via stores).
- **Stores** → worker factories (`getCryptoWorker`, `getLabWorker`), db (e.g. `sqliteStorage`, `walletStore`).
- **db** → `getEncryptionWorker()` from `encryption.ts` (encrypt, session-open checks, near-zero unwrap). The page worker API does not return arbitrary plaintext or raw key bytes. `lab-factory` (main thread) → `getLabDatabase`, `ensureLabMigrated`.
- **Workers** → WASM and, for hosted peers, the secrets port. The encryption worker spawns crypto, Arkade, Bark, and Lightning by URL and keeps the secrets port. The page receives only each rail worker’s public API port. See [Workers and channels](#workers-and-channels).

### Circular dependencies

There is **no** module import from the encryption worker to a rail worker module. It spawns them by URL. Rail-worker bundles do still reach `encryption-factory.ts` through lifecycle and database imports, so that file must not construct `encryption.worker.ts`. The constructor lives in `encryption-worker-bootstrap.ts`. Lab state is loaded and saved from the **main thread** in lab-factory.

### Notable coupling

- **Persistence → encryption worker:** The db layer uses `getEncryptionWorker()` from `encryption.ts` (`encryptData`, `sessionOpensCiphertext`, `unwrapNearZeroSessionSecret`). Key derivation and AES-GCM encrypt/decrypt run in the encryption worker (WASM Argon2 in `wasm-pkg/bitcoin_codex_encryption/` plus Web Crypto in the worker); it has no wallet or Bitcoin code. Generic `decryptData` is not on the page-facing worker API.
- **Duplicate WASM load:** Two workers (crypto and lab) each instantiate `@/wasm-pkg/bitcoin_codex_crypto`. This is acceptable (separate processes, no shared mutable state) but should be kept in mind—there is no single shared WASM instance.
- **Lab vs wallet types:** `lab-api` and `crypto-types` are separate; `TransactionDetails` (crypto) and lab’s tx details are different types. No circular type dependency; wallet and lab have separate type surfaces.

### Who may import whom

- **db** may import the encryption worker factory for encryption (`encryption.ts`: encryptData, sessionOpensCiphertext, unwrapNearZeroSessionSecret). It must not import a generic decrypt that returns payload plaintext.
- **New worker code** must not import app stores. Arkade and Lightning bundles already reach `encryption-factory.ts` through lifecycle and database modules. Because of that, `encryption-factory.ts` must not construct the encryption worker, and the encryption worker must not statically import a rail worker module. Spawn stays a `new Worker(new URL(...))` in `hosted-peer-spawn.ts`.