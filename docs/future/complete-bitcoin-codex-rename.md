# Complete Bitcoin Codex rename

Planning note. Nothing here is implemented.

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

55 hits. No stored wallet, no wire identity, no account outside the repo. Rename the identifier and every import in one pass. No WASM rebuild: none of these names are written into a package or into OPFS.

| Remnant | Hits | Suggested name |
| --- | --- | --- |
| `BitboardArkadeWasm`, `loadBitboardArkadeWasm`, `frontend/src/lib/arkade/load-bitboard-arkade-wasm.ts` | 13 | `BitcoinCodexArkadeWasm`, `loadBitcoinCodexArkadeWasm`, `load-bitcoin-codex-arkade-wasm.ts`. Ten hits are in `frontend/src/workers/arkade.worker.ts`. Move the file and the imports together, the same way the bark loader moved. |
| `BitboardCryptoModule` in `frontend/src/workers/crypto.worker.ts` | 8 | `BitcoinCodexCryptoModule`. The type is local to that worker. |
| `readBitboardWalletVersion` in `frontend/common/bitcoin-codex-version.ts` | 8 | `readBitcoinCodexVersion`. Importers: both Vite configs and `frontend/src/db/__tests__/database.test.ts`. One call sits on the Workbox cache-id line in `frontend/vite.config.ts`; that cache id itself is phase 2. |
| E2E header, window flag, and encryption `Symbol` | 8 | `x-bitcoin-codex-e2e-arkade-regtest`, `x-bitcoin-codex-e2e-bark-regtest`, `window.__bitcoinCodexE2eSkipBarkExitSettle`, `Symbol.for('bitcoin-codex.encryptionWorkerConstructor')`. Sites: `frontend/src/lib/e2e/dev-server-flag-headers.ts`, `frontend/src/vite-env.d.ts`, `frontend/src/lib/bark/e2e/bark-regtest-env.ts`, `frontend/tests/e2e/bark-refresh-regtest.spec.ts`, `frontend/src/workers/encryption-factory.ts`, and one mention in `doc/ARCHITECTURE.md`. |
| Favicon path `/bitboard-icon.png` | 5 | `bitcoin-codex-icon.png`. Rename `frontend/public/bitboard-icon.png` and `landing-page/public/bitboard-icon.png`, then the hrefs in `frontend/index.html` and the three landing HTML files. `ReceiveQrCode.test.tsx` asserts the QR image is not that icon. |
| Landing marquee, sqlite redaction fixture, fake host | 4 | Replace `BITBOARD PWA WALLET` in `landing-page/src/App.tsx`. Update the `bitboard.sqlite` assertion in `SqliteStorageUnavailableBanner.test.tsx` and the `bitboard.example` host in `arkade-operator-vercel-function.test.ts`. |
| Old plan `.cursor/architecture/plans/maybe/library_domain_evolution_56b386e4.plan.md` | 9 | Optional. The plan is historical. Edit it only if that note should match current names. |

Also rename the file `docs/future/bitboard-network-types.md` when its heading is already "Bitcoin Codex network types". The GitHub URL inside that file stays until phase 3. The filename itself is not part of the 195 content hits.

---

## Phase 2 — Tricky renames

33 hits. Each one is safe for the wallet files, and each one still has a second reader: another tab, the privacy policy, a server, or a shell script.

### Broadcast channels (2)

| Current name | File |
| --- | --- |
| `bitboard-wallet-db-changed` | `frontend/src/lib/wallet/wallet-cross-tab-sync.ts` |
| `bitboard-lab-state-persisted` | `frontend/src/lib/lab/lab-cross-tab-sync.ts` |

Suggested names: `bitcoin-codex-wallet-db-changed` and `bitcoin-codex-lab-state-persisted`. Tabs on the old name stop hearing tabs on the new name until every tab has reloaded. No stored data.

### Browser storage keys (14)

| Current key | Site |
| --- | --- |
| `bitboard.legalLocale` | `LEGAL_LOCALE_STORAGE_KEY` in `frontend/src/lib/shared/legal-locale.ts`. Quoted in `PrivacyPolicyEn.tsx` and `PrivacyPolicyDe.tsx`. |
| `bitboard_infomode_hint_shown` | `frontend/src/components/InfomodeHintToast.tsx` |
| `bitboard_lab_debug` | `frontend/src/lib/lab/lab-pipeline-debug.ts`, `frontend/tests/e2e/helpers/lab-debug.ts` |
| `bitboard_near_zero_banner_dismissed` | `frontend/src/components/NearZeroSecurityBanner.tsx` |
| `bitboard_no_mnemonic_backup_banner_dismissed:${walletId}` | `frontend/src/components/NoMnemonicBackupBanner.tsx` |

The other hits are docs in `docs/persistence/general.md` and `docs/persistence/lab.md`.

Copy each key to the `bitcoin-codex` name once, then read the new key. Language, banner dismissals, and the lab debug flag otherwise reset. The privacy policy quotes `bitboard.legalLocale`, so both policy files change in the same edit.

### Workbox cache id (1)

`frontend/vite.config.ts` sets `` bitboard-wallet-${version} ``. Suggested template: `` bitcoin-codex-${version} ``. The next load downloads assets again. The old cache stays until the browser evicts it. No migration.

### Bark user-agent (6)

| Current value | Site |
| --- | --- |
| `bitboard/{version}` | `bitcoin-codex-bark/src/session.rs`, `bitcoin-codex-bark/src/regtest_session.rs` |
| `bitboard/server-notice` | `x-user-agent` in `frontend/api/bark/read-handshake-psa.ts` |
| the token `bitboard/` | both privacy policies, and one mention in `docs/future/wallet-secrets-persistence-simplification.md` |

Suggested prefix: `bitcoin-codex/`. The privacy policy quotes `bitboard/` because that is the byte string on the wire, so the policy changes with the constant. This is a bark WASM change: rebuild bark and hard-refresh after it.

### Regtest patch filenames (4)

| Current path | Callers |
| --- | --- |
| `scripts/verify-arkade-regtest-bitboard-patches.sh` | `scripts/start-arkade-regtest.sh`, `scripts/start-bark-regtest.sh` |
| `scripts/patches/arkade-regtest-bitboard.patch` | the verify script |

Suggested names: `verify-arkade-regtest-patches.sh` and `arkade-regtest-bitcoin-codex.patch`. Rename the script, the patch, and both callers together. The container names inside the stack are already `bitcoin-codex-regtest-*`. This phase edits shell scripts, so it waits for an explicit yes.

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

17 hits, plus the repository itself. Do this when the GitHub repository moves off `Radivis/bitboard-pwa-wallet`. GitHub keeps a redirect from the old URL. Update the in-repo links in the same change so they do not depend on that redirect.

| Remnant | Hits | Sites |
| --- | --- | --- |
| `github.com/Radivis/bitboard-pwa-wallet` | 4 | `frontend/common/public-links.ts` (`GITHUB_REPOSITORY_URL`), `README.md`, `landing-page/README.md`, `docs/future/bitboard-network-types.md` |
| Comments that name the repo root `bitboard-pwa-wallet/` | 4 | `frontend/common/bitcoin-codex-version.ts`, `scripts/version-lib.mjs`, `scripts/sync-version.mjs`, `scripts/verify-version.mjs` |
| npm package `bitboard-pwa-wallet` | 4 | `frontend/package.json`, `frontend/package-lock.json`, root `package-lock.json` |
| npm package `bitboard-wallet-landing-page` | 5 | `landing-page/package.json`, `landing-page/package-lock.json`, `scripts/sync-version.mjs`, `scripts/verify-version.mjs` |

`scripts/verify-version.mjs` and `scripts/sync-version.mjs` assert those package names. Renaming the packages without updating the scripts fails the version check. Publishing the new names to the npm registry is a separate step. The packages are not currently the thing users install from the registry. The landing package is in this phase because its name is the other published identity of this repo.

The new repository name is undecided.

---

## Phase 4 — Vercel and domain rename

54 hits. Do this when the Vercel project and the public hostnames move. The new hostnames are undecided. Code, the Vercel project, and DNS have to change together. A code-only replace points the app at a host that does not exist, and a Vercel-only rename makes the fiat-rate proxy reject preview deploys.

### Public domains (33)

`bitboard-wallet.com` and `app.bitboard-wallet.com`.

Sites: `README.md`, `frontend/index.html`, `frontend/.env.example`, `frontend/src/lib/fiat/fiat-rates-proxy-cors.ts` and its test, `frontend/api/fiat-rates/[...path].ts`, `landing-page/src/landing-page-links.ts`, `landing-page/index.html`, `landing-page/install.html`, `landing-page/privacy.html`, `docs/deploy/fulmine-delegator-vps.md`.

### Vercel preview host (10)

Preview deploys use `https://bitboard-pwa-wallet-<id>-radivis-projects.vercel.app`.

The allowlist is a regex in `frontend/src/lib/fiat/fiat-rates-proxy-cors.ts` and `frontend/api/fiat-rates/[...path].ts`, with tests in `fiat-rates-proxy-cors.test.ts`. `docs/deploy-vercel.md` and `.github/workflows/deploy-vercel-preview.yml` name the same host. Renaming the Vercel project changes this host. The regex has to match the new project name or preview deploys lose the rates proxy.

### Preview alias (11)

`bitboard-preview.vercel.app` is the stable alias of the latest preview deploy.

Sites: the alias step in `.github/workflows/deploy-vercel-preview.yml`, the CORS allowlists above, `docs/deploy-vercel.md`, and `CHANGELOG.md`. Point the alias at the new hostname in Vercel and in those files in the same change.
