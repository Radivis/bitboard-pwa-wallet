# Security

This document describes how Bitcoin Codex keeps user credentials and wallet secrets safe, and states inherent limitations of the web / PWA environment.

For **reporting vulnerabilities** in Bitcoin Codex, see the repository root [SECURITY.md](../SECURITY.md).

---

## 1. Threat model

**Scope:** Local PWA, no backend. All assets and API calls go to Esplora (or a dev proxy). There are no server-side secrets.

- **In scope:** Browser storage (SQLite/OPFS, settings), worker and main-thread handling of passwords/mnemonics/keys, Esplora URLs and validation, input validation (addresses, amounts, descriptors, URLs), dependency advisories.
- **Out of scope:** Physical access, OS-level attacks, and full penetration testing.

---

## 2. Security measures

### 2.1 Sensitive data: creation, storage, and clearing

**Where secrets are created**

- **Mnemonic:** Generated only in the **crypto worker** via WASM (`generate_mnemonic`). After creation it reaches the main thread when intentionally shown to the user (create backup step, seed phrase backup) and in the other flows listed under [Known main-thread plaintext exceptions](#known-main-thread-plaintext-exceptions).
- **Password:** Comes only from user input. During an unlocked wallet session it is held exclusively in the **encryption worker** (`beginSecretsSession` / `endSecretsSession`). The crypto worker and arkade worker never store or receive the password over Comlink; they call session-scoped `decrypt` / `encrypt` on the secrets channel. The main thread does not keep the password after handing it to the encryption worker. It still handles the password transiently: the user types it there, and one-shot password parameters are passed from the main thread for pre-unlock flows (wallet backup manifest, seed phrase reveal, change-password re-encryption, near-zero wrapper). In near-zero mode the main thread also generates and unwraps the session secret that stands in for the password (see [Known main-thread plaintext exceptions](#known-main-thread-plaintext-exceptions)).
- **Derived keys:** Created only inside the **encryption worker**: Argon2id (WASM) then Web Crypto `importKey` for AES-GCM. Used only for encrypt/decrypt; the raw key buffer is zeroed with `fill(0)` after `importKey`. A comment in code notes that Web Crypto may retain internal copies of the key.

**Worker-to-worker secrets channel**

- **Goal, not a hard boundary:** Decrypted wallet secrets (mnemonic, or the wallet **payload** JSON that holds descriptor wallets, Lightning metadata, and Arkade metadata) are kept off the main thread wherever the flow allows it. This limits how often and how long plaintext sits in the main thread’s memory. It does **not** protect against script running on the main thread during an unlocked session (XSS, a malicious dependency, a hostile extension) for the flows listed below. The encryption worker’s page-facing Comlink API does **not** expose `decryptData`, `decryptDataWithPassword`, `deriveKeyBytes`, or `setSecretsPort`. A script on the page cannot ask the worker to return an arbitrary plaintext or the raw AES key. The flows that do bring plaintext to the main thread are listed in [Known main-thread plaintext exceptions](#known-main-thread-plaintext-exceptions).
- The **secrets channel** is created inside the encryption worker. That worker spawns the crypto, Arkade, Bark, and Lightning workers and passes each one the client end of a `MessageChannel`. `decrypt` on that channel returns plaintext to the child only. The page keeps one end of a different channel. The child exposes its public API on the other end. The page never receives the decrypt end. Port layout, retry, the ciphertext host, and the Vite spawn constraint are in [Workers and channels](ARCHITECTURE.md#workers-and-channels).
- Decrypt/encrypt for “resolve descriptor wallet” and “update changeset” run via this channel: crypto worker requests decrypt/encrypt from the encryption worker over the port; plaintext secrets stay in the workers. On these paths the main thread only passes encrypted blobs between the crypto worker and the app’s DB layer. DB operations are initiated from the main thread via Kysely; the actual SQLite/OPFS access is performed by the WaSqlite worker (Kysely’s `WaSqliteWorkerDialect`), not the main thread.
- The import duplicate check keeps stored mnemonics in the encryption worker: the main thread sends the pasted phrase plus each wallet id and its mnemonic ciphertext, and the worker returns only the first matching wallet id. The check does not count as an in-flight session operation, so locking can end the session while it runs; the next wallet's decrypt then fails and the import aborts.
- **Change app password and near-zero upgrade** (`reencryptAllWalletSecretsWithNewPassword`) work the same way: the encryption worker decrypts each wallet’s payload and mnemonic with the old password and encrypts the same plaintext with the new one. The main thread only reads and writes ciphertext. The passwords themselves still cross the main thread: the user types them, and near-zero mode unwraps its session secret there before passing it in as the old password.
- The **password check before signed wallet export** (`useWalletBackupExport`) tries the typed password on the active wallet’s payload ciphertext in the encryption worker and returns only whether it opened. The payload and the mnemonic use the same app password, so the mnemonic is not decrypted for this check.
- The **receiving descriptor** on Receive is read the same way: the crypto worker decrypts the payload over the channel and returns the public descriptor (extended public key with key origin and checksum). After the `public-payload-descriptors` migration the stored value is already public, and the conversion leaves it unchanged.
- The **mainnet balance probe** (`sumMainnetOnChainBalanceFromEncryptedPayload`) decrypts the payload in the crypto worker, opens a short-lived WASM session per mainnet descriptor wallet, and returns only the satoshi total or an unverifiable flag. Descriptors, changesets, and the rest of the payload stay in the worker. Delete-wallet and factory-reset use that result and do not decrypt on the page.
- The channel is established by `ensureSecretsChannel()` after `beginWalletSecretsSession(password)` on unlock. That wait does not create ports; it waits until the encryption worker has finished attaching the child. When the user manually locks the wallet, Arkade and Bark sessions flush and those workers are terminated, then the crypto worker is terminated, `endWalletSecretsSession()` clears the password from the encryption worker, the Lightning worker is terminated, and `resetSecretsChannel()` clears the ready flags. The next attach creates new secrets ports. The encryption worker itself keeps running.

The [production browser check](../TESTING.md#production-worker-and-csp-checks) unlocks a test wallet and supplies a synthetic encrypted Lightning payload through a ciphertext host. The hosted rail returns only the expected public fields, with no fixture plaintext marker or transferred secrets port in the observed page replies and callbacks. After the UI finishes locking, a new hosted rail cannot decrypt the same fixture. This checks that workflow, not every possible worker message or wallet operation.

#### Known main-thread plaintext exceptions

The flows below bring decrypted secrets (or the password-equivalent near-zero session secret) to the main thread. **Inherent** means the plaintext has to reach the DOM or starts there. **Implementation-driven** means the work could move into a worker but currently runs in TypeScript on the main thread, usually because the wallet DB layer (Kysely) and the code that transforms the payload live there.

After the `public-payload-descriptors` migration, descriptor strings in the payload are public, and spending needs the mnemonic (see **Mnemonic vs. payload** below). The payload is still sensitive: it holds Lightning NWC connections, Arkade metadata and SDK persistence, and chain history.

Mnemonic:

- **Seed phrase entry on import** (inherent): The user types or pastes the phrase into the page. The main thread sends it to the crypto worker for validation and derivation, and to the encryption worker for the duplicate check.
- **New-wallet backup step** (inherent): The generated mnemonic is shown so the user can write it down.
- **Seed phrase reveal** (`SeedPhraseBackup`, inherent): The encryption worker requires a credential on every reveal. For a password-protected wallet, the freshly entered app password must decrypt the mnemonic ciphertext; being unlocked is not sufficient. In near-zero mode the UI can supply the stored wrapper instead. The worker unwraps it and uses that secret only if it opens the mnemonic ciphertext, so an old wrapper cannot authorize reveal after a password upgrade. Only a 12- or 24-word phrase is returned to the page; the payload is not decrypted. This does not protect a password or phrase while the user is entering or viewing it on a compromised page.

Wallet payload (descriptor wallets, Lightning NWC connections, Arkade metadata):

- **Lightning connect form** (`LightningWallets`, inherent): The user pastes a `nostr+walletconnect://` URI into the page. The page sends that string to the lightning worker for the connection test and to store it. The worker does not return it. After a successful save, the form clears the field and the save retry state drops the URI. A failed save keeps the URI until retry succeeds or the wallet locks. Stored connection strings, snapshot edits, and NWC calls (`getBalance`, `listPayments`, `createInvoice`, `payInvoice`, `getInfo`) stay in the lightning worker. The page receives connection ids, labels, balances, and payment rows.
- **Lightning invoices and preimages** (inherent): A bolt11 invoice and a payment preimage reach the page because the screen shows them or the user supplied the invoice. They are not the NWC connection secret.
- **Bumper session open** (`resolveBumperHydrateForSessionOpen`): The crypto worker returns that one SegWit v0 row’s public descriptor, changeset, and full-scan flag. Hydrate restores from the changeset. The rest of the payload stays in the worker.

Password-equivalent session secret:

- **Near-zero mode** (`near-zero-security`, implementation-driven): The main thread generates the random session secret and passes it to `beginWalletSecretsSession`. Unwrap goes through `unwrapNearZeroSessionSecret`: the encryption worker decrypts with the public wrapper password and returns the string only when it is the canonical base64 of 32 bytes. Payload JSON is rejected. Checks that a password or the live session opens a wallet payload return a boolean (`passwordOpensCiphertext`, `sessionOpensCiphertext`); the payload stays in the worker. The unwrapped secret is also the old password when upgrading to a real app password. Near-zero mode already treats this secret as recoverable by anyone with device access, so this adds no exposure beyond that stated trade-off.

Development only:

- **E2E Bark fixture export** (`e2e-bark-regtest-control`): Returns the mnemonic and the regtest record envelope to Playwright via `window`. The export checks `VITE_E2E_BARK_REGTEST` in a dev build before using the supplied test password for `revealWalletMnemonic` or reading the envelope. The envelope comes from the bark worker (`readRegtestRecordEnvelopeForE2e`), which checks the same flag and does not return the rest of the payload. `window.__e2eExportBoardedBarkFixture` is installed only when that flag is on.

When adding a flow that decrypts `wallet_secrets`, prefer the secrets channel or a worker method that returns only the result the main thread needs (as the import duplicate check does). If the plaintext has to reach the main thread, add the flow to this list with its reason. A new production import of `decryptData`, `decryptDataWithPassword`, `revealStoredMnemonic`, `revealWalletMnemonic`, `unwrapNearZeroSessionSecret`, or the `loadWalletSecrets*` / `updateWalletSecretsPayloadWithRetry` helpers is rejected by `no-restricted-imports` in `frontend/eslint.config.js`. That includes those helpers from `db/__tests__/wallet-secrets-plaintext.ts`. Those decrypt and payload-load names are not exported to the page. The mnemonic-reveal allowlist is `reveal-wallet-mnemonic.ts`, `SeedPhraseBackup.tsx`, and the dev-only Bark fixture (phrase only). The only allowed importer of `unwrapNearZeroSessionSecret` is `near-zero-security.ts`. `revealStoredMnemonic` still refuses plaintext that is not a 12- or 24-word mnemonic. `unwrapNearZeroSessionSecret` refuses anything that is not a near-zero session secret. The page-facing worker also omits `deriveKeyBytes` and `setSecretsPort`. The secrets channel’s `decrypt` end stays inside the encryption worker and the rail worker it spawned, so page script cannot open that channel and decrypt a blob it read from SQLite.

**Storage**

- **Encrypted at rest:** The `wallet_secrets` table stores two ciphertexts per wallet row: a **payload** blob (`encrypted_data`, `iv`, `salt`, `kdf_phc`) for the non-mnemonic secrets JSON (descriptor wallets, Lightning NWC metadata, Arkade wallet metadata and SDK persistence blob), and a **separate mnemonic** blob (`mnemonic_encrypted_data`, `mnemonic_iv`, `mnemonic_salt`, `mnemonic_kdf_phc`). Both are encrypted with the Bitcoin Codex app password using **Argon2id** + **AES-256-GCM**; salt and IV are unique per encryption. Each blob has a **PHC-style Argon2id parameter string** (`kdf_phc` / `mnemonic_kdf_phc`) so the correct memory, time, and parallelism costs are always explicit at rest. Two parameter sets are used in practice:
  - **Production (default):** 64 MB memory, 3 iterations, parallelism 4, 32-byte key. Used for new encryption when the app is not built with the CI flag.
  - **CI:** 64 MB memory, 2 iterations, parallelism 1, 32-byte key. Used when `VITE_ARGON2_CI=1` at build time (e.g. in CI for faster tests and E2E), and for decrypting data that was encrypted with these params.
- **Unencrypted:** The `wallets` table (ids, names) and `settings` (e.g. custom Esplora URLs). No passwords or mnemonics are stored in settings.

**Mnemonic vs. payload (moderate hardening, not per-descriptor-wallet isolation)**

- The **BIP39 mnemonic is the master secret** from which descriptors are derived. Storing it in a **separate ciphertext** from the rest of the wallet secrets allows many routine operations to **decrypt only the payload** (e.g. updating a descriptor wallet changeset, resolving an existing descriptor wallet, listing or saving NWC connections) **without** decrypting the mnemonic. The mnemonic is decrypted when an operation **requires** the seed: first-time derivation of a new descriptor wallet, displaying the backup phrase, re-encrypting all secrets with a new app password, and **on-chain signing**. Signing decrypts it in the crypto worker, once per sign call, over the secrets channel. The active BDK wallet is otherwise watch-only: the worker installs signing keys for that call and removes them from the wallet before returning. Removal is not memory zeroing: the freed mnemonic and key bytes can remain in WASM linear memory and the JS heap until overwritten. Loading, syncing, switching, and drafting a transaction do not decrypt the mnemonic. This is **incremental** hardening: it reduces unnecessary exposure of the master seed during normal use; it is **not** a substitute for hardware signing or a compromised-host guarantee.

- **Payload descriptors are public:** After the `public-payload-descriptors` migration, each descriptor wallet stores the public descriptor (xpub with key origin and checksum), derived from the seed with an empty BIP39 passphrase. The mnemonic is what spends. The payload is still sensitive: it holds Lightning NWC connections, Arkade metadata and SDK persistence, and chain history that reveals addresses and balances. That one-time migration decrypts the old payload in the crypto worker and rewrites each private descriptor there. The main thread receives only the next ciphertext.

- **Blast radius:** Bitcoin Codex **does not** aim to limit exposure to a **single** descriptor wallet. The payload JSON still contains **every materialized** descriptor wallet’s public descriptors and changesets (plus Lightning connection rows) in one structure; when that payload is decrypted for persistence, **all of that** can exist in memory for that operation. At runtime, **one** BDK wallet is loaded in WASM at a time, which limits **active** chain state. Signing keys live in that wallet only for the duration of one sign call. Further isolation (e.g. separate ciphertext per descriptor wallet) would be a larger architectural trade-off and is **not** currently planned.

**Clearing and lock**

- **Session:** `sessionStore.clear()` sets `password: null`. It does **not** overwrite the previous string in memory (see limitations below).
- **Lock:** From Settings, “Lock Wallet” calls `lockWallet()`, terminates the crypto worker, resets the secrets channel, clears the session, and clears the auto-lock timer. Idle auto-lock is suppressed while near-zero security is configured (not started, disarmed if the flag appears later, skipped if a due timer fires); it is armed after the user sets a real password. Manual lock still works. No password or mnemonic is stored in URL, `localStorage`, or `sessionStorage`.
- **Lightning worker on lock:** Lock waits for an in-flight NWC `payInvoice` before it tears anything down, because the hub may pay after the request leaves the device and a local abort would look like a failed payment. The `@getalby/sdk` timeouts bound that wait: about 4.4 s to connect to the relay, 5 s to publish, and 60 s for the reply. So lock can keep the session key in the encryption worker for up to about 70 s after it starts, while the UI already shows the locked state. Lock does not wait for other Lightning calls (balance, payment list, invoice creation, chain tip, connection test); terminating the lightning worker rejects them. The secrets session ends before the lightning worker is terminated, so a lightning worker that a late call starts afterwards cannot decrypt the payload.
- **Wallet deletion:** Deleting the active wallet terminates the lightning worker (after an in-flight payment settles), which drops that wallet's NWC connection strings and closes its NWC clients. Deleting another wallet tells the lightning worker to drop that wallet's connection strings and close its clients.

### 2.2 Storage and persistence

- **Backend:** SQLite via WaSqlite with OPFS; **two separate database files**: `bitboard-wallet` (wallet persistence: `wallets`, `settings`, `wallet_secrets`) and `bitboard-lab` (lab state: blocks, utxos, lab_addresses, etc.). See [ARCHITECTURE.md](ARCHITECTURE.md).
- **Encryption algorithm:** Argon2id (production: 64 MB, 3 iter, 4 par; CI: 64 MB, 2 iter, 1 par) + AES-256-GCM; 16-byte random salt, 12-byte random IV per encryption. Implemented in the encryption worker and `bitcoin_codex_encryption` WASM. Set `VITE_ARGON2_CI=1` when building for CI to use the lighter CI params for new encryption and keep test runs fast.

**Multiple browser tabs**

Bitcoin Codex may be open in more than one tab at once. Each tab runs its own workers and WASM session; lifecycle phase state is **not** shared across tabs. What is shared is the underlying OPFS SQLite files.

- **Writer serialization (Web Locks):** Mutating paths acquire an exclusive Web Lock before touching OPFS:
  - `bitboard-wallet-writer` — wallet secrets CAS updates, rail lifecycle save/sync orchestrators that persist ciphertext.
  - `bitboard-lab-writer` — lab state writes (`persistLabState`, `runLabWriteOp`).
  Implementation: `frontend/src/lib/shared/opfs-writer-lock.ts`. Within one tab, a FIFO queue plus re-entrant hold depth prevents deadlocks when nested writes occur (e.g. save orchestrator calling persistence that also takes the lock).
- **When `navigator.locks` is available:** Only one tab at a time holds the exclusive lock for a given database; other tabs block until the writer finishes. This is the intended production behavior in current Chromium, Firefox, and Safari.
- **When `navigator.locks` is absent:** The app still serializes writes **within the same tab**, but **does not** block concurrent writers in other tabs. Two tabs can then interleave OPFS writes to the same file. Mitigations that remain in place:
  - SQLite **WAL** mode tolerates concurrent readers with a single writer; brief read-during-write is acceptable for UI refresh.
  - `wallet_secrets` updates use **optimistic concurrency** (`revision` column, CAS retries in `updateWalletSecretsPayloadWithRetry`) so a stale write fails and retries instead of silently overwriting a peer tab’s ciphertext.
- **Cross-tab cache sync:** After a successful commit, a tab may broadcast a lightweight invalidation message (`wallet-cross-tab-sync`, `lab-cross-tab-sync`) so peers refetch TanStack Query data. Malformed BroadcastChannel payloads are rejected before invalidation. This does **not** replicate unlock state, passwords, or lifecycle phases — peers still enforce their own unlock and load gates.
- **Operational guidance:** For strongest persistence guarantees, avoid editing the **same wallet** from two tabs simultaneously. Using one tab for the wallet and another only for read-only or unrelated pages is lower risk; two tabs both syncing/saving the same unlocked wallet increases the chance of CAS retries or, without Web Locks, rare write ordering issues.

See also [docs/wallet-rail-lifecycle.md](../docs/wallet-rail-lifecycle.md) (cross-tab section) and [frontend/docs/FRONTEND_STRUCTURE.md](../frontend/docs/FRONTEND_STRUCTURE.md) (OPFS writer locks).

### 2.3 External communication

- **Esplora:** Used only for chain data and transaction broadcast. Default and custom Esplora URLs are validated with `validateEsploraUrl`; non-regtest/non-lab require HTTPS. No secrets are sent to Esplora; no logging of URLs that could carry sensitive query parameters.

### 2.4 Input and validation

- **Addresses:** Frontend uses `isValidAddress` (prefix check); crypto uses full parsing and network checks.
- **Amounts:** `parseBTC` converts user input to satoshis; it returns 0 for NaN, negative, or non-finite input and clamps to `Number.MAX_SAFE_INTEGER` to avoid overflow. Send flows enforce positive amounts and balance checks on the frontend; WASM also rejects zero send amounts (e.g. Arkade `send_payment` returns a validation error when `amount_sats` is 0).
- **Descriptors:** Loaded from encrypted storage or produced by WASM; not user-typed. WASM boundary uses strings/serializable data only; no raw buffer pointers exposed.

### 2.5 Dependencies and audits

- **Rust:** `cargo deny check advisories` runs in CI (see `.github/workflows/audit.yml`). Wallet-backup signatures use **`ml-dsa` 0.1.2** (FIPS-204). That release verifies signatures produced by the previous pin, `0.1.0-rc.8`.
- **Frontend and landing page:** The same workflow runs Socket CLI for npm in **`frontend/`** and **`landing-page/`** when the API key is set; Socket is optional, but strongly recommended for CI. Lefthook audit steps may be commented out; consider `npm audit` for local pre-push checks.

### 2.6 Logging

- Production code does not log passwords, mnemonics, or key material. Worker init and health checks log only non-sensitive messages. Dev/test components (e.g. CryptoTest) that can display a mnemonic must not be included in production builds or must be behind a dev-only route.

### 2.7 Data exports (local ZIP backups)

Settings let users export the two SQLite databases as ZIP files on their device (nothing is uploaded by this flow).

- **Wallet database export** — The archive includes the wallet SQLite file plus a manifest that **cryptographically signs** a digest of that file using ML-DSA; the signing key is derived from the user’s app password with Argon2id using **fixed backup-signing PHC profiles** (production and CI variants). Import verifies the manifest; verification only accepts those **known backup `kdf_phc` strings**, so manifests cannot smuggle arbitrary Argon2 cost parameters.
- **Lab database export** — The archive contains only the lab SQLite file. There is **no signature and no authenticity guarantee**: integrity depends entirely on trusting the source of the ZIP. Importing a lab backup **replaces local lab state** (simulation / test data on this device). It does **not** by itself compromise main-wallet keys, but a malicious file could spoof lab balances or owners in the UI until the user notices.

### 2.8 Near-zero security mode

Optional first-run path. A random session secret is wrapped with a **fixed passphrase in source** (`NEAR_ZERO_WRAPPER_PASSWORD`) and stored in SQLite settings. Anyone with local OPFS / device access can unwrap it. That is the intended trade-off, not a lock-screen.

While near-zero is configured:

- Idle auto-lock is suppressed (manual lock still works).
- You cannot revert to near-zero after setting an app password.
- Whole-wallet export is only possible with an app password (the control is disabled in near-zero). Settings → Security → Data Backups shows a note next to **Export wallet data** that exports require an app password. Wallet **import** stays available: it replaces the local SQLite file and reloads, so leftover wrap-vs-payload checks still apply to the imported file. A signed backup from this app cannot be wrap-encrypted.
- Opening the app, Library, Lab (browse), or Settings (browse) does **not** restore the secrets session.
- A secrets session is required only for **operations** that decrypt `wallet_secrets` or load WASM from those secrets. Those operations unwrap the stored session secret instead of asking for an app password (`restoreNearZeroSecretsSessionForOperation`):
  - **Wallet UI** (`WalletRouteSecretsGate` on `/wallet/*`): restore while the route is gated (`hydrateNearZeroSessionForWalletRoute`).
  - **Action-gated unlock** on Settings and Lab (`ensureWalletUnlockedForAction` / `useRequireUnlockedWallet`): descriptor reveal, network or address-type switch, mine-to-wallet, and similar.
  - **Seed phrase reveal** (`SeedPhraseBackup`): restore or reuse the near-zero session to determine whether to skip the prompt, then send the stored wrapper ciphertext as the credential. The worker does not use the live session for reveal. If leftover near-zero settings no longer open the wallet, reveal still asks for the app password.

**Recovery**

- If the wrapped secret **decrypts** but **does not open** `wallet_secrets` (for example a “set a real password” upgrade that re-encrypted wallets and then failed before clearing near-zero settings), Bitcoin Codex **ends** that secrets session and shows the normal app-password unlock dialog. Enter the password you chose if you have one.
- If the wrap itself cannot be read (corrupt settings), Bitcoin Codex does **not** factory-wipe from the failed-unlock screen: wipe still requires an unlocked wallet when wallets exist. Use the browser’s **clear this site’s data** (or equivalent). That deletes local wallets. Recover from a seed phrase or a signed wallet backup.

---

## 3. Inherent limitations of the web / PWA environment

The following cannot be fully eliminated in a browser-based wallet:

**Session password**

- JavaScript strings are **immutable**. The app password lives in the encryption worker for the unlock lifetime; `endWalletSecretsSession()` drops the reference on lock but cannot overwrite the previous string’s backing memory. That memory may remain until the engine reclaims it.

**Web Crypto and key material**

- After deriving a key and calling `crypto.subtle.importKey`, we zero our `Uint8Array` with `fill(0)`. The browser’s Web Crypto implementation may still keep **internal copies** of the key; we have no way to clear those.

**No secure element**

- There is no hardware secure element. Keys and secrets exist in process memory and are only as safe as the browser and OS.

**Memory and debugging**

- Process memory can be inspected (e.g. DevTools, debugging, or a compromised machine). Extensions and other scripts in the same origin can potentially observe behavior. We rely on worker isolation and on keeping secrets off the main thread where possible to reduce the attack surface; this does not stop same-origin script during an unlocked session (see [Known main-thread plaintext exceptions](#known-main-thread-plaintext-exceptions)).

**Content-Security-Policy**

- The wallet policy in `frontend/vercel.json` is enforcing on every path. `script-src` is `'self' 'wasm-unsafe-eval'`, so unexpected script is limited. `img-src` is `'self' data: blob:'`. App images are same-origin files or a `data:` PNG. A page script cannot hide a secret in a remote image URL.
- `connect-src` stays `'self' https: wss: http://127.0.0.1:* http://localhost:*`. A user-configured Esplora URL or NWC relay is a legal destination. A static host list would break those settings. An open proxy through `/api` would be the same leak. This CSP blocks unexpected script and does not block exfiltration of data the page already holds. The payload work above is what shrinks that data. `form-action` and `navigate-to` are not a substitute for that decision.
- `npm run dev` and the Playwright server send that policy as `Content-Security-Policy-Report-Only`, without `upgrade-insecure-requests`. Browsers ignore that directive in a report-only policy and log an error for every document and worker that receives it. An enforcing header breaks Vite’s dev preamble (an inline module script). The deployed policy stays enforcing, keeps `upgrade-insecure-requests`, and does not add `'unsafe-inline'` or `ws:` for that. See [docs/deploy-vercel.md](../docs/deploy-vercel.md).

**Storage trust**

- OPFS and the browser’s storage are trusted to the same degree as the browser and OS. We do not assume protection against a fully compromised device.

**Physical and OS-level attacks**

- Physical access, keyloggers, or OS-level compromise are out of scope for this document; the threat model focuses on in-browser and storage security.

### 2.2 Arkade (VTXO layer)

- **Mnemonic use:** The Arkade worker decrypts the mnemonic locally (via the encryption worker secrets channel) only to build a `MnemonicIdentity`. The mnemonic is not part of the persisted SDK blob and is not decrypted on the main thread during normal Arkade flows.
- **Encrypted persistence:** Arkade SDK export, merge, and encrypt run entirely in the Arkade worker using the same MessageChannel secrets API as descriptor-wallet changesets. The main thread only reads and writes ciphertext blobs for `wallet_secrets` CAS updates; it never decrypts the payload JSON or receives plaintext `sdkPersistenceJson` during session open, flush, operator sync, or connection management.
- **Local VTXO state:** Full Arkade SDK repository state (VTXOs, contracts, boarding UTXOs, tx history) is stored in `sdkPersistenceJson` inside the encrypted `wallet_secrets` payload. Boarding secret keys and other sensitive payload fields therefore stay off the main thread during Arkade persist paths. Reopening the wallet does not require the Arkade operator; cooperative operations (send, board, delegate) still use the operator when online.
- **Third parties:** Arkade payments rely on the **Arkade operator** (batch settlement) and, when enabled, a **Bitcoin Codex Fulmine delegator** per network for VTXO renewal. Delegation uses presigned intents; the delegator cannot change outputs or take custody.
- **Exits:** Collaborative exit requires the operator. Unilateral exit broadcasts from local VTXO state and an on-chain bumper wallet (same mnemonic); it does not require the operator after unroll but needs sufficient bumper UTXOs for fees.
- **Trust:** Users should understand preconfirmation vs on-chain finality. See [docs/arkade-bitcoin-codex-model.md](../docs/arkade-bitcoin-codex-model.md) and [Arkade security documentation](https://docs.arkadeos.com/learn/core-concepts/security-and-trust-model.md).


## References

- [ARCHITECTURE.md](ARCHITECTURE.md) — Tech stack, data flow, workers, persistence.