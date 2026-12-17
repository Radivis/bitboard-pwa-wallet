# From generation counters to AbortControllers

Planning note. The wallet-database file check already uses an `AbortSignal`. The sections below are the remaining counters that exist to drop a late result. Nothing in those sections is implemented.

Related:

- Reference: `cancelWalletDatabaseAccessCheck` in `frontend/src/db/wallet-database-access-failure.ts`, called from `frontend/src/db/introduction-completion-read-canary.ts`
- Which finished work may paint the dashboard: [dashboard-scope-guards.md](./dashboard-scope-guards.md)

---

## The swap

A generation counter answers one question: is this still the attempt we started? The caller captures a number, awaits, and returns when the number has moved.

An `AbortController` is that number. The next attempt, or the event that means "stop caring," calls `abort()`. After each `await`, the check is `signal.aborted`. There is no second comparison against a module-level integer.

What it does not do:

- It does not stop work that never observes the signal. `getFileHandle` and a WASM scan still run to the end. The signal only stops the result from being applied.
- It does not replace a reason. "Timed out" and "a newer session started" are both "not current" once aborted. A flag still has to say which one happened when the caller throws a different error for each.
- Rejecting the old attempt with a `Stale` error is the wrong shape where a thrown failure is a real outcome. The stale path must not be classified as that failure. Apply the result only while the signal is current, and let a real failure reject as itself.

Create the controller before the first `await`. A controller created halfway through the function leaves a gap that still needs a generation.

---

## Already done

`reportWalletDatabaseAccessFailure` aborts the previous file check and starts another. An introduction read aborts and starts nothing. `classifyingAccessFailure` still hides the banner while a check is in flight. The empty classification object and the `===` comparison against it are gone.

`drops a wallet-file check that an introduction read superseded` in `frontend/src/db/__tests__/introduction-completion-read-canary.test.ts` is the test shape: hold the probe, abort, then resolve, and assert the store did not take the late result.

---

## Straight swaps

### Fiat provider clamp

`clampDefaultFiatCurrencyToProviderDiscovery` in `frontend/src/stores/fiat-denomination-clamp.ts`.

`clampRequestGeneration` is incremented, one `fetchQuery` runs, and the function returns when the number has moved. A fast provider change does not cancel discovery. One controller per call, aborted by the next call, is the whole counter. `fetchQuery` accepts a signal, so this request can actually stop. The file check cannot.

### Full-scan toast

`syncActiveWalletAndUpdateState` and `dismissAbandonedBlockchainScan` in `frontend/src/lib/wallet/wallet-utils.ts`.

`blockchainScanGeneration` and `cancelledBlockchainScanGeneration` exist so a switch or lock can mark the scan that is on screen. A later resolution of that scan dismisses the toast and throws `On-chain scan cancelled` instead of writing a balance. One controller per scan, aborted from `dismissAbandonedBlockchainScan`, is that mark. The Esplora scan still runs to the end unless the scanner takes the signal.

---

## Already both

`syncBarkEmergencyExitAutomation` in `frontend/src/lib/bark/bark-emergency-exit-automation.ts`.

The tip loop already takes an `AbortSignal`. `automationGeneration` is still there because the controller is created after `readProceedAutomatically`, and because `finally` must not unsubscribe a newer run. The number covers that gap: `token !== automationGeneration` before the controller exists, and `activeAutomationRun?.generation === token` when the loop ends.

Create the controller at the start of `sync`. `signal.aborted` then replaces the token checks. The `finally` question becomes whether this controller is still the active one.

---

## Not a mechanical swap

Arkade load (`loadGeneration` in `frontend/src/lib/wallet/lifecycle/arkade-load-lifecycle-orchestrator.ts`), Bark load, and Bark sync (`sessionGeneration` in `bark-load-lifecycle-orchestrator.ts` and `bark-sync-lifecycle-orchestrator.ts`).

Each one bumps a generation and checks it after awaits, including on teardown (`forceResetArkadeLoadLifecycleForTeardown` and the `sessionGeneration = 0` resets). A signal aborted on teardown would replace `generation !== sessionGeneration`.

Bark load's session-start timeout also bumps the generation and sets `sessionStartTimedOut`. That flag decides whether to throw `SessionStartTimeoutError` or return quietly. Aborting the signal cannot tell those two endings apart, so the timeout flag stays. The worker calls do not observe a signal today, so abort would not stop them.
