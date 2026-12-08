# General persistence

Shared concerns that span all rails: the wallet SQLite schema, encryption, Zustand settings persistence, library, near-zero security mode, and backup/import.

See [overview.md](overview.md) for the high-level architecture diagram.

## Wallet SQLite schema (`bitboard-wallet`)

Types: `frontend/src/db/schema.ts`  
Initial migration: `frontend/src/db/migrations/wallet/20260417120000_initial_wallet_schema.ts`

| Table | Purpose |
|-------|---------|
| `wallets` | Wallet list: `wallet_id`, `name`, `created_at`, `no_mnemonic_backup` |
| `wallet_secrets` | Encrypted mnemonic + payload; `revision` for CAS |
| `settings` | Key/value store for Zustand persist and app config |
| `library_history` | Article visit timestamps |
| `library_articles` | Article bookmarks (`is_bookmarked`) |
| `device_data_migrations` | One row per device-level data migration: `migration_name`, `applied_at`, plaintext `result` |
| `wallet_data_migrations` | One marker per (`wallet_id`, `migration_name`) with `applied_at`; no result column |

Bookkeeping tables: `schema_migrations`, `schema_migrations_lock` (Kysely migrator).

### Data migrations

Rewrites of stored data (as opposed to schema changes) live in `frontend/src/db/data-migrations/`.

- **Device migrations** (`device-data-migrations.ts`) rewrite plaintext device settings. `ensureSchemaAndDataMigrated()` in `database.ts` is the single guard before any app-database access: it runs schema migrations, then device data migrations, once per opened database (reset by `destroyDatabase`). Schema-only migration is not exported. Their `result` may only hold facts derived from plaintext settings.
- **Wallet migrations** (`wallet-data-migration-registry.ts`) rewrite the encrypted `WalletSecretsPayload` inside the crypto worker (`migrateWalletSecretsPayload`). They run for every wallet at unlock, before any rail loads (`runPendingWalletDataMigrationsForUnlock`), after the crypto worker is healthy and the secrets channel is open. A failure fails the unlock. The worker returns ciphertext. The main thread inserts each wallet's markers in the same transaction as that ciphertext, with the CAS revision check.
- **Privacy rule:** every wallet gets every marker, and its payload is always re-encrypted, whether or not the migration changed anything. Neither the markers nor `wallet_secrets.updated_at` should reveal wallet contents. Per-wallet outcomes belong in the encrypted payload.
- New wallets get all markers in the same transaction that stores their secrets. `deleteWalletCompletely` removes them.

Migration failure reports are written to OPFS as `wallet-schema-migration-failure.json` (`wallet-migration-failure-report.ts`).

## Encryption

| Layer | Location | Role |
|-------|----------|------|
| KDF | `bitcoin-codex-encryption` (WASM) | Argon2id |
| Symmetric crypto | `frontend/src/db/encryption.ts` → encryption worker | AES-256-GCM |
| Session password | `encryption.worker` memory | Cleared on lock |
| Secrets channel | `frontend/src/workers/secrets-channel.ts` | Preferred path: workers decrypt over the channel. Some payload transforms still decrypt on the main thread ([SECURITY.md](../../doc/SECURITY.md)) |

`wallet_secrets` uses **split storage**: mnemonic ciphertext in separate columns from the main payload (`mnemonic_encrypted_data` vs `encrypted_data` for `WalletSecretsPayload` JSON). On-chain `externalDescriptor` / `internalDescriptor` strings in that payload are public. The `public-payload-descriptors` wallet data migration rewrites older private descriptor strings on the next unlock.

API surface: `frontend/src/db/wallet-persistence.ts` — `loadWalletSecrets`, `updateWalletSecretsPayloadWithRetry`, `updateWalletSecretsEncryptedPayloadWithRetry`, etc.

## Zustand persisted stores

All use `sqliteStorage` → `settings` table. Hydration helper: `frontend/src/lib/settings/persisted-store-hydration.ts`.

| Store | Settings key | Persisted fields | Store version |
|-------|--------------|------------------|---------------|
| `walletStore` | `wallet-storage` | `networkMode`, `addressType`, `accountId`, `activeWalletId` | — |
| `lightningStore` | `lightning-storage` | `activeConnectionIds`, `invoices` | — |
| `featureStore` | `feature-storage` | Feature flags (Lightning, mainnet, regtest, segwit, UTXO, Arkade, periodic sync) | 4 |
| `themeStore` | `theme-storage` | `themeMode` | — |
| `fiatDenominationStore` | `fiat-denomination-storage` | Fiat mode, currency, provider | — |
| `bitcoinDisplayUnitStore` | `bitcoin-display-unit-storage` | `defaultBitcoinUnit` | — |
| `periodicSyncStore` | `periodic-sync-storage` | Per-rail sync intervals | 1 |

Stores without `persist` hold session-only UI state (e.g. `unilateralExitControlStore`, `sendStore`, and the unilateral-exit job/prefs/failure caches hydrated from `sdkPersistenceJson`). Unilateral-exit durable state is documented in [unilateral-exit.md](unilateral-exit.md).

## Near-zero security mode

`frontend/src/db/near-zero-security.ts`

| Setting key | Purpose |
|-------------|---------|
| `near_zero_security_active` | `'1'` when mode is on |
| `near_zero_wrapped_session_secret` | Random session secret wrapped with fixed passphrase `!Near 0 Security!` |

The in-memory flag lives in `nearZeroSecurityStore` (not persisted itself). Documented as offering no meaningful security — convenience for local development or quick app tests only. After an app password is chosen, reverting to near-zero is impossible. Whole-wallet export is only possible with an app password (disabled in near-zero, with a note next to the export button). Wallet import remains available in near-zero (replace SQLite and reload).

## Library persistence

| Module | Table | Purpose |
|--------|-------|---------|
| `frontend/src/db/library-history.ts` | `library_history` | Recent article paths |
| `frontend/src/db/library-articles.ts` | `library_articles` | Bookmarks by slug |

## localStorage and sessionStorage

Minimal use only — never for secrets.

| Key / pattern | Storage | Data |
|---------------|---------|------|
| `bitcoin-codex.legalLocale` | `localStorage` | `en` / `de`. A one-shot read copies `bitboard.legalLocale` when the new key is empty. |
| `bitcoin-codex_lab_debug` | `localStorage` | Lab pipeline debug flag. A one-shot read copies `bitboard_lab_debug`. |
| Banner dismiss keys | `sessionStorage` | Tab-session UI dismissals (near-zero, no-mnemonic-backup, infomode hints) |

## Backup and import

| Target | Format | Notes |
|--------|--------|-------|
| Wallet | Signed ZIP of wallet SQLite | ML-DSA manifest signing via `bitcoin-codex-encryption` |
| Wallet import | Replace OPFS file | `opfs-sqlite-replace-and-reload.ts` |
| Lab | Unsigned ZIP | Replace-only |

Factory reset: `wipe-all-app-data-opfs-and-reload.ts` removes both OPFS databases and reloads.
Wipe aborts rails **without flushing** (state is discarded). Zustand persist is soft-blocked first; `getDatabase()` is hard-blocked only immediately before Kysely destroy + OPFS remove. If destroy has not completed, a wipe error clears the teardown guards so retry can proceed.

## Concurrency

| Mechanism | Constant / column | Scope |
|-----------|-------------------|-------|
| Web Lock | `bitboard-wallet-writer` | Wallet DB writes |
| Web Lock | `bitboard-lab-writer` | Lab DB writes |
| CAS | `wallet_secrets.revision` | Encrypted payload updates (max 8 retries) |

`blockSqliteStoragePersistForTeardown()` stops Zustand I/O early during factory reset. `blockWalletAndLabDatabaseAccessForTeardown()` hard-blocks `getDatabase()` immediately before destroy so OPFS files are not reopened.

## Related documentation

- [Application architecture](../../doc/ARCHITECTURE.md) — TanStack Query vs Zustand
- [Security](../../doc/SECURITY.md) — what must never leave encrypted storage
- [Wallet rail lifecycle](../wallet-rail-lifecycle.md) — per-rail save gates
