# Persistence architecture overview

Bitcoin Codex stores durable state in **SQLite over OPFS** (Origin Private File System), not IndexedDB. Sensitive wallet data is encrypted at rest; WASM workers hold ephemeral runtime state that is flushed back to SQLite through per-rail lifecycle orchestrators.

This folder documents **what** is persisted, **where**, and **how** reads and writes are coordinated. For rail load/sync/save orchestration, see [wallet rail lifecycle](../wallet-rail-lifecycle.md). For application-wide data flow, see [application architecture](../../doc/ARCHITECTURE.md).

## Documents in this folder

| Document | Scope |
|----------|--------|
| [bitcoin-onchain.md](bitcoin-onchain.md) | BDK descriptor wallets, changesets, Esplora sync metadata |
| [lightning.md](lightning.md) | NWC connections, encrypted snapshots, Lightning store |
| [arkade.md](arkade.md) | Arkade accounts, `sdkPersistenceJson`, Arkade WASM envelope |
| [bark.md](bark.md) | Bark rails, per-network record envelopes, Bark WASM adaptor |
| [unilateral-exit.md](unilateral-exit.md) | Unilateral-exit materials, watches, job/prefs/failure stores |
| [lab.md](lab.md) | Lab simulator chain state, entities, mempool |
| [general.md](general.md) | Shared wallet DB, encryption, Zustand settings, library, backups |

## Storage backends

```mermaid
flowchart TB
  subgraph opfs [OPFS SQLite files]
    WDB[(bitboard-wallet)]
    LDB[(bitboard-lab)]
  end

  subgraph wallet_db [bitboard-wallet tables]
    wallets[wallets]
    secrets[wallet_secrets]
    settings[settings]
    lib[library_*]
  end

  subgraph lab_db [bitboard-lab tables]
    chain[blocks / utxos / mempool]
    entities[lab_entities / lab_addresses]
    ops[lab_mine_operations / lab_tx_operations]
  end

  WDB --> wallet_db
  LDB --> lab_db
```

| OPFS basename | Constant | Entry module | Purpose |
|---------------|----------|--------------|---------|
| `bitboard-wallet` | `WALLET_SQLITE_OPFS_BASENAME` | `frontend/src/db/database.ts` | Wallet metadata, encrypted secrets, UI settings, library |
| `bitboard-lab` | `LAB_SQLITE_OPFS_BASENAME` | `frontend/src/db/lab-database.ts` | Chain simulator state |

There is **no IndexedDB fallback**. If OPFS or SQLite is unavailable, the app shows `SqliteStorageUnavailableBanner` and does not silently degrade.

## Two persistence layers

### 1. Encrypted wallet secrets (`wallet_secrets`)

The `wallet_secrets` row holds two ciphertexts, both encrypted with the user's wallet password (Argon2id + AES-256-GCM): the mnemonic, and a JSON payload (`WalletSecretsPayload`). Descriptor strings in that payload are public (xpub with key origin and checksum). The mnemonic is what spends. All rail-specific secrets for a Bitcoin Codex wallet share the payload blob:

```typescript
interface WalletSecretsPayload {
  descriptorWallets: DescriptorWalletData[]           // on-chain
  lightningNwcConnections: StoredNwcLightningConnection[]
  arkadeAccounts: StoredArkadeAccount[]
  activeArkadeAccountIdByNetwork: Partial<Record<ArkadeSupportedNetworkMode, string>>
  barkAccounts: StoredBarkAccount[]
}
```

Writes use **optimistic concurrency** on the `revision` column (`updateWalletSecretsPayloadWithRetry`, max 8 retries). See `frontend/src/db/wallet-persistence.ts`.

### 2. Plaintext settings (`settings`)

Zustand stores that opt into `persist` use `sqliteStorage` (`frontend/src/db/storage-adapter.ts`), which reads and writes key/value rows in the `settings` table. This holds UI preferences, feature flags, and non-secret configuration (e.g. custom Esplora URLs).

Passwords, mnemonics, and NWC URIs are **never** stored in `localStorage` or `sessionStorage` (see [SECURITY.md](../../doc/SECURITY.md)).

## WASM runtime vs durable state

| Worker | WASM crate | Runtime (ephemeral) | Flushed to |
|--------|------------|---------------------|------------|
| `crypto.worker` | `bitcoin-codex-crypto` | Watch-only `ACTIVE_WALLET`; signing keys for one sign call | `descriptorWallets[].changeSet` in encrypted payload |
| `arkade.worker` | `bitcoin-codex-arkade` | `JsonPersistenceDb` | `sdkPersistenceJson` on active Arkade account |
| `bark.worker` | `bitcoin-codex-bark` | in-memory `StorageAdaptor` | `recordEnvelope` on `barkAccounts` for the open network |
| `lab.worker` | `bitcoin-codex-crypto` (`lab_*`) | In-memory `LabState` | Lab SQLite via `lab-factory.ts` on main thread |
| `encryption.worker` | `bitcoin-codex-encryption` | Session password in worker memory | Not persisted (except near-zero wrapper; see [general.md](general.md)) |

Rail workers decrypt through a `MessageChannel` to `encryption.worker` (`secrets-channel.ts`). Some payload transforms still decrypt on the main thread; those flows are listed in [SECURITY.md](../../doc/SECURITY.md).

## Concurrency and teardown

| Mechanism | Lock name | Used for |
|-----------|-----------|----------|
| Web Locks API | `bitboard-wallet-writer` | Wallet SQLite + `wallet_secrets` CAS writes |
| Web Locks API | `bitboard-lab-writer` | Lab SQLite snapshot writes |
| CAS | `wallet_secrets.revision` | Concurrent encrypted payload updates |

Factory reset (`wipe-all-app-data-opfs-and-reload.ts`) soft-blocks Zustand persist, aborts Arkade without flushing, hard-blocks `getDatabase()`, then removes OPFS files.

## TanStack Query vs persistence

**Principle:** TanStack Query caches async pipeline results (balances, tx lists, operator sync). Durable state is written **before** `setQueryData`. Zustand holds UI preferences and transient dashboard snapshots — not authoritative chain or operator data.

Each rail has a save orchestrator that gates persistence on lifecycle phase. See [wallet rail lifecycle](../wallet-rail-lifecycle.md).

## Schema migrations

| Database | Mechanism | Failure handling |
|----------|-----------|------------------|
| `bitboard-wallet` | Kysely forward migrations in `frontend/src/db/migrations/wallet/` | Report at OPFS `wallet-schema-migration-failure.json` |
| `bitboard-lab` | Kysely forward migrations in `frontend/src/db/migrations/lab/` | Same pattern via lab migrator |

Zustand stores may carry their own `version` + `migrate` (e.g. `featureStore`, `periodicSyncStore`). Arkade SDK JSON has an independent version in Rust (`BITBOARD_ARKADE_PERSISTENCE_VERSION`, currently **12**).

## Key file index

| Area | Primary paths |
|------|---------------|
| Wallet DB | `frontend/src/db/database.ts`, `schema.ts`, `wallet-persistence.ts` |
| Lab DB | `frontend/src/db/lab-database.ts`, `lab-schema.ts`, `workers/lab-factory.ts` |
| Zustand adapter | `frontend/src/db/storage-adapter.ts` |
| Domain types | `frontend/src/lib/wallet/wallet-domain-types.ts` |
| On-chain WASM | `bitcoin-codex-crypto/src/wallet.rs`, `bitcoin-codex-crypto/src/lib.rs` |
| Arkade WASM | `bitcoin-codex-arkade/src/persistence.rs` |
| Bark WASM | `bitcoin-codex-bark/src/record_store.rs`, `bitcoin-codex-bark/src/session.rs` |
| Encryption | `bitcoin-codex-encryption/`, `frontend/src/db/encryption.ts` |
