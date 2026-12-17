# Complete Bitcoin Codex rename

Planning note. Phase 1 is done. Phase 3's GitHub URL and frontend package name are done. The rest of phase 3, phases 2 and 4, and the dangerous section are not fully done.

This is the rest of the Bitboard to Bitcoin Codex rename. A search on 8 Dec 2026 found 195 occurrences of `bitboard` in 73 tracked files (`git grep -o -i bitboard`, excluding `wasm-pkg`, `target`, `node_modules`, and `dist`). The hits below add up to that 195.

Related:

- OPFS basenames: `frontend/src/db/opfs/opfs-sqlite-database-names.ts`
- Writer locks: `frontend/src/lib/shared/opfs-writer-lock.ts`
- Persistence map: [docs/persistence/overview.md](../persistence/overview.md)
- Backup entry names: `frontend/src/lib/wallet/wallet-backup-constants.ts`, `frontend/src/lib/lab/lab-backup-constants.ts`

The four phases are independent. Phase 1 does not require phase 2. Phases 3 and 4 wait on an account or DNS change outside this tree. The dangerous section is not a phase: those strings stay until a migration exists.

---

## Dangerous renames

These strings are how an installed browser finds the wallet. A search-and-replace that only changes the constant opens an empty database, or lets two versions of the app write the same file.

36 hits.

### OPFS database files (22)

| Current name | Constant or site |
| --- | --- |
| `bitboard-wallet` | `WALLET_SQLITE_OPFS_BASENAME` |
| `bitboard-lab` | `LAB_SQLITE_OPFS_BASENAME` |
| `bitboard-wallet-wal` | sidecar removed in `frontend/src/db/opfs/__tests__/opfs-root-file-retry.test.ts` |

Two hits are the constants. The other twenty are docs that name the files (`docs/persistence/overview.md`, `docs/persistence/general.md`, `docs/persistence/lab.md`, `doc/ARCHITECTURE.md`, `doc/SECURITY.md`) and that test.

SQLite in OPFS also creates `-wal` and `-shm` siblings. A new basename without copying every sibling looks like a fresh install: the old wallet is still on disk and the app no longer opens it.

Required step, when this is actually done:

1. On first launch, copy `bitboard-wallet`, `bitboard-lab`, and their `-wal` / `-shm` siblings to the new basenames (`bitcoin-codex-wallet`, `bitcoin-codex-lab`).
2. Open the new names.
3. Delete the old entries only after the new files open.
4. Update the persistence docs in the same change.

### Web Locks (14)

| Current name | Constant |
| --- | --- |
| `bitboard-wallet-writer` | `WALLET_WRITER_LOCK_NAME` |
| `bitboard-lab-writer` | `LAB_WRITER_LOCK_NAME` |

Two hits are the constants in `frontend/src/lib/shared/opfs-writer-lock.ts`. Twelve are docs (`doc/SECURITY.md`, `docs/persistence/general.md`, `docs/persistence/overview.md`, `docs/persistence/lab.md`, `docs/wallet-rail-lifecycle.md`, `frontend/docs/FRONTEND_STRUCTURE.md`, `docs/future/wallet-secrets-persistence-simplification.md`).

The lock name is not stored. After every tab reloads, the new name is enough. The hazard is a mixed reload: an old tab still holds `bitboard-wallet-writer` while a new tab holds `bitcoin-codex-wallet-writer`, and both write the same OPFS file.

`bitboard-active-session` appears once, as an example in `docs/future/wallet-secrets-persistence-simplification.md`. It is not a live lock.

Suggested names, only together with the OPFS migration: `bitcoin-codex-wallet-writer` and `bitcoin-codex-lab-writer`.

---

## Phase 1 — Safe renames

Done. The names below are the ones that landed. The historical plan under `.cursor/architecture/plans/maybe/` was left as written. The Workbox cache id later moved to `bitcoin-codex-${version}` in phase 2.

No WASM rebuild: none of these names are written into a package or into OPFS.

| Remnant | Landed name |
| --- | --- |
| Arkade loader | `BitcoinCodexArkadeWasm`, `loadBitcoinCodexArkadeWasm`, `frontend/src/lib/arkade/load-bitcoin-codex-arkade-wasm.ts` |
| Crypto worker type | `BitcoinCodexCryptoModule` in `frontend/src/workers/crypto.worker.ts` |
| Version reader | `readBitcoinCodexVersion` in `frontend/shared/bitcoin-codex-version.ts`, both Vite configs, and `database.test.ts` |
| E2E and encryption symbol | `x-bitcoin-codex-e2e-arkade-regtest`, `x-bitcoin-codex-e2e-bark-regtest`, `window.__bitcoinCodexE2eSkipBarkExitSettle`, `Symbol.for('bitcoin-codex.encryptionWorkerConstructor')` |
| Favicon | `/favicon.svg` in `frontend/public/`, linked from `frontend/index.html` and the three landing HTML files. `landing-page/public/favicon.svg` is a symlink to that file. |
| Visible copy and fixtures | Landing marquee says `BITCOIN CODEX`. The sqlite redaction fixture and the operator-proxy test host use `bitcoin-codex`. |
| Network-types note | `docs/future/bitcoin-codex-network-types.md`. The GitHub URL inside that file stays until phase 3. |

---

## Phase 2 — Tricky renames

33 hits. Each one is safe for the wallet files, and each one still has a second reader: another tab, the privacy policy, a server, or a shell script.

### Broadcast channels (2)

| Current name | File |
| --- | --- |
| `bitboard-wallet-db-changed` | `frontend/src/lib/wallet/wallet-cross-tab-sync.ts` (kept for now) |
| `bitcoin-codex-lab-state-persisted` | `frontend/src/lib/lab/lab-cross-tab-sync.ts` (renamed) |

`bitboard-wallet-db-changed` stays until a later pass. Suggested name when that happens: `bitcoin-codex-wallet-db-changed`. Tabs that still have the old lab channel open stop hearing tabs on `bitcoin-codex-lab-state-persisted` until every tab has reloaded. No stored data.

### Browser storage keys (14)

Done. Readers copy a legacy `bitboard` value into the new key once and then delete the old key. The privacy policies quote `bitcoin-codex.legalLocale`.

| Key | Storage |
| --- | --- |
| `bitcoin-codex.legalLocale` | `localStorage` |
| `bitcoin-codex_infomode_hint_shown` | `sessionStorage` |
| `bitcoin-codex_lab_debug` | `localStorage` |
| `bitcoin-codex_near_zero_banner_dismissed` | `sessionStorage` |
| `bitcoin-codex_no_mnemonic_backup_banner_dismissed:${walletId}` | `sessionStorage` |

### Workbox cache id (1)

Done. `frontend/vite.config.ts` sets `` bitcoin-codex-${version} ``. The next load downloads assets again. The old `bitboard-wallet-*` cache stays until the browser evicts it.

### Bark user-agent (6)

Done. The wire prefix is `bitcoin-codex/`.

| Value | Site |
| --- | --- |
| `bitcoin-codex/{version}` | `bitcoin-codex-bark/src/session.rs`, `bitcoin-codex-bark/src/regtest_session.rs` |
| `bitcoin-codex/server-notice` | `x-user-agent` in `frontend/api/bark/read-handshake-psa.ts` |
| the token `bitcoin-codex/` | both privacy policies |

`docs/future/wallet-secrets-persistence-simplification.md` still says `bitboard/wallet_secrets/v1/...`. That is a proposed ciphertext binding string, not the Bark user-agent, so it stays until that design is implemented.

### Regtest patch filenames (4)

Done. The script is `scripts/verify-arkade-regtest-patches.sh`. The patch is `scripts/patches/arkade-regtest-bitcoin-codex.patch`. Both `scripts/start-arkade-regtest.sh` and `scripts/start-bark-regtest.sh` call the new script. Container names in the stack stay `bitcoin-codex-regtest-*`.

### Legacy backup entry names (6) — leave the values

Import still accepts ZIPs written before the export rename:

| Constant | Value |
| --- | --- |
| `LEGACY_WALLET_BACKUP_SQLITE_ENTRY_NAME` | `bitboard-wallet-backup.sqlite` |
| `LEGACY_WALLET_BACKUP_MANIFEST_ENTRY_NAME` | `bitboard-wallet-backup.manifest.json` |
| `LEGACY_LAB_BACKUP_SQLITE_ENTRY_NAME` | `bitboard-lab-backup.sqlite` |

Sites: `frontend/src/lib/wallet/wallet-backup-constants.ts`, `frontend/src/lib/lab/lab-backup-constants.ts`, `frontend/src/lib/lab/lab-backup-import.ts`, `bitcoin-codex-encryption/src/wallet_backup.rs`. Current export names are already `bitcoin-codex-backup.*` and `bitcoin-codex-lab-backup.*`. Dropping the legacy values makes those old ZIPs fail to import.

---

## Phase 3 — GitHub rename

Done for the repository URL and the frontend package name. The GitHub repository is [Radivis/bitcoin-codex](https://github.com/Radivis/bitcoin-codex). In-repo links use that URL so they do not depend on GitHub's redirect from `Radivis/bitboard-pwa-wallet`.

| Remnant | Landed name |
| --- | --- |
| `github.com/Radivis/bitboard-pwa-wallet` | `github.com/Radivis/bitcoin-codex` in `frontend/shared/public-links.ts` (`GITHUB_REPOSITORY_URL`), `README.md`, `landing-page/README.md`, `docs/future/bitcoin-codex-network-types.md` |
| Comments that named the repo root `bitboard-pwa-wallet/` | `bitcoin-codex/` in `frontend/shared/bitcoin-codex-version.ts` and `scripts/version-lib.mjs` |
| npm package `bitboard-pwa-wallet` | `bitcoin-codex` in `frontend/package.json`, `frontend/package-lock.json`, root `package-lock.json`, `scripts/sync-version.mjs`, `scripts/verify-version.mjs` |

Still open: npm package `bitboard-wallet-landing-page` in `landing-page/package.json`, `landing-page/package-lock.json`, `scripts/sync-version.mjs`, and `scripts/verify-version.mjs`. That package is published (`"private": false`). Renaming it is a registry identity change, so it stays until that name is chosen. `scripts/verify-version.mjs` and `scripts/sync-version.mjs` assert the landing package name.

---

## Phase 4 — Vercel and domain rename

The Vercel project slug is now `bitcoin-codex`. Preview hosts for both `bitcoin-codex-<id>-radivis-projects.vercel.app` and `bitboard-pwa-wallet-<id>-radivis-projects.vercel.app` stay on the fiat-rate allowlist. Public hostnames still include both `bitboard-wallet.com` and `bitcoin-codex.com`. The workflow assigns the stable preview alias `bitcoin-codex-preview.vercel.app`. `bitboard-preview.vercel.app` stays allowed. A code-only replace of a hostname that is not assigned on Vercel points the app at a host that does not exist.

### Public domains (33)

`bitboard-wallet.com` and `app.bitboard-wallet.com`.

Sites: `README.md`, `frontend/index.html`, `frontend/.env.example`, `frontend/src/lib/fiat/fiat-rates-proxy-cors.ts` and its test, `frontend/api/fiat-rates/[...path].ts`, `landing-page/src/landing-page-links.ts`, `landing-page/index.html`, `landing-page/install.html`, `landing-page/privacy.html`, `docs/deploy/fulmine-delegator-vps.md`.

### Vercel preview host

The project slug is `bitcoin-codex`. Preview deploys use `https://bitcoin-codex-<id>-radivis-projects.vercel.app`. The allowlist also accepts `https://bitboard-pwa-wallet-<id>-radivis-projects.vercel.app`.

The regex is in `frontend/src/lib/fiat/fiat-rates-proxy-cors.ts` and `frontend/api/fiat-rates/[...path].ts`, with tests in `fiat-rates-proxy-cors.test.ts`. `docs/deploy-vercel.md` and `.github/workflows/deploy-vercel-preview.yml` name the same hosts. `app.bitboard-wallet.com` and `app.bitcoin-codex.com` are both exact allowlist entries.

### Preview alias

The workflow assigns `bitcoin-codex-preview.vercel.app` after each preview deploy. `bitboard-preview.vercel.app` remains an exact CORS origin. The historical changelog line still names the old alias.
