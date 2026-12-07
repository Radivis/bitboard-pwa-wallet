# On-chain data and Bitcoin Codex wallets

This document records how Bitcoin Codex handles **on-chain balance and transaction display** relative to **Bitcoin Codex wallets** (`wallet_id`) and **descriptor wallets**.

For network/address switching, Esplora timing, and lab vs live paths, see [`descriptor-wallet-switching.md`](descriptor-wallet-switching.md).

For why incremental Esplora sync needs a post-sync **anchor+chain reconcile** pass (BDK “Pending incoming” vs Esplora confirmed UTXOs), see [`esplora-bdk-anchor-reconcile.md`](esplora-bdk-anchor-reconcile.md).

## BDK changeset is the single source of truth

- **Balance and transaction history** come from the BDK wallet loaded in WASM from `DescriptorWalletData.changeSet` (encrypted inside `wallet_secrets`).
- After unlock or network switch, the app reads `getBalance()` and `getTransactionList()` from the loaded BDK wallet immediately — no duplicated tx/balance cache in the encrypted payload.

## Last successful Esplora sync timestamp

- Each descriptor wallet may store `lastSuccessfulEsploraSyncAt` (ISO string): when Esplora sync last completed successfully for that descriptor wallet.
- Used only for **stale UX** (“last verified with Esplora”) when the current session has not completed Esplora sync yet or sync failed.
- **Not set** on Labnet or WASM-only paths without Esplora.

## Labnet

- On Labnet, on-chain activity comes from the lab SQLite simulator, not BDK/Esplora snapshots or timestamps.

## Lightning (unchanged)

- Lightning NWC balance/history snapshots remain separate; see [`lightning-bitboard-wallet-model.md`](lightning-bitboard-wallet-model.md).
