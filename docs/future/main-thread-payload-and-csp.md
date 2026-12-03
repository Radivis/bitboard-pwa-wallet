# Main-thread payload work and CSP exfiltration

Planning note for the remaining security-architecture work after public payload descriptors, the worker-side password check and re-encryption, and the decrypt-import lint. Steps 1–5 below are implemented. Steps 6–7 and the CSP section are not. Each remaining step is meant to become its own implementation plan. Do not treat this file as that plan.

Related:

- Current rules and the exception list: [doc/SECURITY.md](../../doc/SECURITY.md)
- Decrypt-import allowlist: `frontend/eslint.config.js`
- A different problem (one blob, long Argon2id writes, cross-thread CAS): [wallet-secrets-persistence-simplification.md](./wallet-secrets-persistence-simplification.md)
- Deployed policy: [docs/deploy-vercel.md](../deploy-vercel.md), `frontend/vercel.json`, `landing-page/vercel.json`

---

## What is already in place

- Stored on-chain descriptors are public. The mnemonic is a separate ciphertext. Signing decrypts it in the crypto worker for that call and clears the keys afterwards. Load, sync, switch, and draft do not decrypt it.
- Change-password re-encryption and the export password check run in the encryption worker. The main thread sees ciphertext and a boolean.
- The import duplicate check returns a wallet id, not the stored phrase.
- `no-restricted-imports` rejects a new production import of `decryptData`, `decryptDataWithPassword`, `revealStoredMnemonic`, `revealWalletMnemonic`, and the `loadWalletSecrets*` / `updateWalletSecretsPayloadWithRetry` helpers unless the file is on the allowlist.
- **Step 1 is done.** `revealStoredMnemonic` returns the phrase and refuses plaintext that is not a 12- or 24-word mnemonic. `SeedPhraseBackup` is the only production importer of `revealWalletMnemonic`.
- **Step 2 is done.** `patchLastSuccessfulEsploraSyncAt` writes `lastSuccessfulEsploraSyncAt`. The main thread sends the wallet id, the descriptor triple, and the timestamp.
- **Step 3 is done.** `ensureBumperSegwit0Row` returns that row's public descriptor, changeset, and full-scan flag. `persistBumperSegwit0Sidecar` returns only the next payload ciphertext, or null when the export is not newer. An existing row is read outside the wallet-secrets writer lock. The lock is taken only when a ciphertext will be stored, and the patch runs again against the current blob.
- **Step 4 is done.** `sumMainnetOnChainBalanceFromEncryptedPayload` decrypts the payload in the crypto worker, opens ephemeral sessions for mainnet descriptor rows, and returns the satoshi total or an unverifiable flag.
- **Step 5 is done.** `migrateWalletSecretsPayload` decrypts the payload in the crypto worker, runs the wallet data migrations, and returns ciphertext. The main thread sends the pending migration names and the historical Signet chain, then writes the ciphertext and markers with the CAS revision check.

The allowlist is the inventory for the steps that are still open. `decryptData` itself stays exported, so a dynamic `import()` or `getEncryptionWorker().decryptData(...)` still bypasses the lint. `revealStoredMnemonic` has the same static-import tripwire, and it also refuses non-mnemonic plaintext.

## Goal

The main thread should stop receiving the wallet payload. A worker method returns only the value the screen needs (a public descriptor, a timestamp write, a balance). The whole JSON, including Lightning connection secrets and Arkade and Bark persistence, stays in the worker that transforms it.

That does not make the main thread safe against script that already runs there. The worker API is still called from the page. What changes is how much of the payload that script can see. The content-security policy then limits where a script that does see plaintext can send it. Those are two plans, in that order: move the payload first, then decide how tight `connect-src` can be.

## Out of scope for these steps

- Seed entry and the new-wallet backup step. The phrase has to be on the page.
- Near-zero mode. The session secret is generated and unwrapped on the main thread on purpose. It is not payload JSON.
- The dev-only Bark fixture export (`e2e-bark-regtest-control`).
- Splitting `WalletSecretsPayload` into per-rail ciphertexts, or shortening the Argon2id read-modify-write. That is [wallet-secrets-persistence-simplification.md](./wallet-secrets-persistence-simplification.md).
- Lab entity mnemonics. They stay plaintext in the lab database.

Shipped wallet data migrations keep their names and their behavior. A step that moves the migration runner must not edit those three existing migrations.

## Payload steps

Do them in this order. Each one removes a production file from the decrypt allowlist. Update [doc/SECURITY.md](../../doc/SECURITY.md) in the same change. Stop a step when the main thread still needs the plaintext for a reason recorded there.

1. **Done. Seed phrase reveal returns only the phrase.** `SeedPhraseBackup` calls `revealWalletMnemonic`. The encryption worker returns the mnemonic and refuses anything that is not a 12- or 24-word phrase. The phrase still reaches the DOM.

2. **Done. Esplora sync timestamp.** `persistLastSuccessfulEsploraSyncAt` calls `patchLastSuccessfulEsploraSyncAt`. The main thread sends the wallet id, the descriptor triple, and the timestamp.

3. **Done. Bumper SegWit v0 row.** `ensureSegwit0DescriptorRow` calls `ensureBumperSegwit0Row`, which uses the same find-or-create path as other descriptor rows and returns the public descriptor, changeset, and full-scan flag. `persistBumperSegwit0SidecarIfAllowed` calls `persistBumperSegwit0Sidecar`, which returns ciphertext only. Both read outside the writer lock when there is nothing to store.

4. **Done. Mainnet balance probe.** `sumMainnetOnChainSatsForWallet` and `listWalletsWithPositiveMainnetOnChainBalance` call `sumMainnetOnChainBalanceFromEncryptedPayload`. The crypto worker opens the sessions and returns the satoshi total or an unverifiable flag. Descriptors and changesets stay in the worker.

5. **Done. Wallet data migrations.** `runPendingWalletDataMigrations` calls `migrateWalletSecretsPayload`. The crypto worker decrypts the payload, runs the TypeScript migrations, and returns ciphertext. The main thread sends the pending migration names and the historical Signet chain, and writes the ciphertext and markers with the CAS revision check. Shipped migrations are unchanged. New migrations are added on the worker registry.

6. **Lightning persistence, then the NWC client.** `lightning-wallet-secrets.ts` and `lightning-wallet-snapshot-persistence.ts` decrypt and write the payload so the main thread can store connection strings and snapshots. `lightning-dashboard-sync.ts` decrypts to read them. The connection string contains the NWC secret, and the NWC client runs on the main thread, so the secret has to reach that client until the client moves. Split the plan: first, snapshot and connection-list edits run in a worker and the main thread receives only what the current client call needs; second, move the NWC client into that worker so the secret never crosses back.

7. **Drop main-thread decrypt.** When steps 1–6 are done, stop exporting `decryptData` and `decryptDataWithPassword` to the page, and delete `loadWalletSecrets*` / `updateWalletSecretsPayloadWithRetry` from the main-thread API. The allowlist should then be empty for production code. Near-zero and the dev-only Bark export stay documented exceptions only if they still need a narrow helper; they should not take the whole payload.

Arkade and Bark already decrypt inside their workers and hand the main thread ciphertext for the CAS write. Leave those paths in place. Step 5 and step 6 must keep using the same revision check so they do not reintroduce a lost concurrent write.

## CSP exfiltration

`script-src` on the wallet is already `'self' 'wasm-unsafe-eval'`. That limits unexpected script. It does not limit where running script can send data it already holds.

The wallet policy in `frontend/vercel.json` is enforcing and is attached to every path. The wide directives are:

- `connect-src 'self' https: wss: http://127.0.0.1:* http://localhost:*`
- `img-src 'self' data: blob: https:`

`https:` and `wss:` exist so a user-configured Esplora URL or NWC relay still works. They also let page script `fetch` or open a WebSocket to any host. `img-src https:` lets the same script set an image URL that carries the secret in the query string. A search of the app sources shows no remote `https:` image; a later plan has to confirm that with the running app before dropping it, because QR and wallet icons might still be drawn from blobs.

The policy is sent by Vercel only. `npm run dev` and the e2e Vite server do not send it, so the policy is not what local runs enforce. The landing site (`landing-page/vercel.json`) is already `connect-src 'self'` and has no `https:` in `img-src`. Leave it.

`worker-src` includes `blob:` and `data:` because Vite and the SQLite WASM worker need them. Tightening that is a worker-loading change, not an exfiltration fix.

Later plans, in this order:

1. **Serve the same policy from the dev and e2e servers**, in report-only first if the enforcing header breaks Vite. [docs/deploy-vercel.md](../deploy-vercel.md) already describes report-only before a tighter enforcing policy. Use that for every change below.

2. **Drop `https:` from `img-src`** if report-only stays quiet. That closes the image-URL leak without touching custom Esplora or NWC.

3. **Decide `connect-src` explicitly.** A static host list breaks custom Esplora URLs and user-chosen NWC relays. Proxying every outbound call through `/api` only helps if the proxy refuses arbitrary destinations; an open forwarder is the same leak. The honest outcome, if custom endpoints stay, is to record in [doc/SECURITY.md](../../doc/SECURITY.md) that this CSP blocks unexpected script and does not block exfiltration of data the page already holds. The payload steps above are what shrink that data.

4. **Trusted Types** (`require-trusted-types-for 'script'`) only as a later XSS-sink plan. It does not stop a dependency that already runs as script, and React needs a real pass before it is enforcing.

`form-action` and `navigate-to` are optional follow-ups once `connect-src` has a decision. They are not a substitute for it.
