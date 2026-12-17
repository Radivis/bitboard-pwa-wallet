# Esplora gateway (arkade-regtest)

mempool/backend v3.3.1 in electrum mode serves `GET /api/tx/:txId/hex` but not `/raw`. The wallet uses Esplora `GET /api/tx/:txId/raw` (binary) for relay detection (`is_tx_relayed_on_network`).

This gateway:

- **`GET /api/tx/:txid/raw`** — bitcoind mempool or confirmed chain only (404 for wallet-only / virtual stubs)
- **`GET /api/tx/:txid/status`** — bitcoind status when the tx is **confirmed**; `{ "confirmed": false }` when bitcoind has it in the mempool (does not proxy a stale Fulcrum confirmation). Proxy only when bitcoind does not have the tx.
- **`GET /api/tx/:txid`** — when bitcoind has the tx, `status` is overwritten from that view, including `confirmed: false` after a reorg. A mined tx gets `block_height` so Bark can leave `AwaitingConfirmation`. Virtual-tree stubs bitcoind lacks stay proxied.
- **`GET /api/blocks/tip/height`** — bitcoind `getblockcount`, so a reorg changes the height the wallet uses to drop its confirmation cache
- **`GET /api/blocks/tip/hash`**, **`GET /api/block-height/:height`**, **`GET /api/blocks`** — bitcoind headers. BDK anchors a confirmed tx only when this chain contains the same block hash as `/tx` status
- **`GET /api/scripthash/:hash/txs`** (and `/chain/:txid`, `/mempool`) — electrum history with each tx `status` replaced from bitcoind when the node has the tx. Electrum lists a mined output as unconfirmed, which leaves the on-chain bumper balance at 0
- **`GET /api/address/:address/utxo`** — bitcoind `scantxoutset` plus mempool outputs. Fulcrum's address index can stay empty for longer than arkd's ~30s cooperative boarding window after `faucet --confirm`
- **`GET /api/tx/:txid/outspend/:vout`** — bitcoind mempool spend, or a scan from the parent block when the child is already confirmed. Electrum returns 404, which leaves a Bark exit in `AwaitingConfirmation`
- **`POST /api/txs/package`** — bitcoind `submitpackage` (JSON array of raw tx hex). mempool electrum returns a generic RPC error, which leaves Bark board funding unbroadcast.
- **`POST /api/tx`** — bitcoind `sendrawtransaction` (raw tx hex, response is the txid). mempool electrum hides the Core error, which leaves Bark offboard and exit broadcasts unsent.
- **All other paths** — proxied to `mempool_web` unchanged

Wired via [`../arkade-regtest.override.yml`](../arkade-regtest.override.yml); host port `MEMPOOL_WEB_PORT` (default 7030) binds here instead of `mempool_web`.

## Manual probes

```bash
# Confirmed or mempool tx (replace TXID)
curl -sf -o /dev/null -w "raw=%{http_code}\n" http://localhost:7030/api/tx/$TXID/raw
curl -sf -o /dev/null -w "hex=%{http_code}\n" http://localhost:7030/api/tx/$TXID/hex

# Unknown txid → 404
curl -sf -o /dev/null -w "%{http_code}\n" \
  http://localhost:7030/api/tx/0000000000000000000000000000000000000000000000000000000000000000/raw

# Tip height (bitcoind getblockcount)
curl -sf http://localhost:7030/api/blocks/tip/height

# CORS on /raw (required for browser WASM from Vite dev server)
curl -sI -H "Origin: http://127.0.0.1:3100" "http://localhost:7030/api/tx/$TXID/raw" | grep -i access-control

# Confirmed status from bitcoind (after mine) even when mempool /status stays unconfirmed
curl -sf "http://localhost:7030/api/tx/$TXID/status" | jq .
```

## Rebuild after code changes

```bash
# From repo root, with regtest stack managed by start-arkade-regtest.sh
docker compose -f regtest/docker/compose.base.yml -f regtest/docker/compose.ark.yml \
  -f docker/arkade-regtest.override.yml build esplora_gateway
docker compose -f regtest/docker/compose.base.yml -f regtest/docker/compose.ark.yml \
  -f docker/arkade-regtest.override.yml up -d esplora_gateway
```
