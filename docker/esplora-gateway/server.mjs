/**
 * Esplora-compatible gateway for arkade-regtest.
 *
 * mempool/backend v3.3.1 (electrum mode) exposes GET /tx/:txId/hex but not /raw.
 * rust-esplora-client and bitcoin-codex-arkade use GET /tx/:txId/raw for relay detection.
 *
 * This service serves from bitcoind when authoritative:
 * - GET /api/tx/:txid/raw — mempool or confirmed chain only (not wallet-only stubs)
 * - GET /api/tx/:txid/status — confirmed body from bitcoind, or confirmed:false when
 *   bitcoind has the tx only in the mempool (reorg). Proxy only if bitcoind lacks the tx.
 * - GET /api/tx/:txid — when bitcoind has the tx, status is overwritten from that view
 *   so a stale Fulcrum confirmation cannot survive a reorg, and Bark sees block_height
 * - GET /api/blocks/tip/height — bitcoind getblockcount
 * - GET /api/blocks/tip/hash, /api/block-height/:height, /api/blocks — bitcoind
 *   headers, so BDK's chain matches confirmation anchors after a reorg
 * - GET /api/scripthash/:hash/txs — upstream history with bitcoind `status`
 *   overlaid (electrum lists mined txs as unconfirmed, so bumper balance stays 0)
 * - GET /api/address/:address/utxo — bitcoind UTXO set + mempool (Fulcrum's
 *   address index lags a mined block past arkd's boarding window)
 *
 * POST /api/txs/package — bitcoind `submitpackage` (mempool electrum returns a generic RPC error)
 * POST /api/tx — bitcoind `sendrawtransaction`
 * All other paths are proxied to mempool_web unchanged.
 */
import http from 'node:http';
import { URL, pathToFileURL } from 'node:url';

import { esploraUtxosForAddress } from './address-utxos.mjs';
import {
  applyAuthoritativeStatuses,
  blockHeightsForEsploraPage,
  esploraBlockInfoFromBitcoindBlock,
} from './chain-view.mjs';

const PORT = Number(process.env.PORT || 8080);
const BITCOIN_RPC_HOST = process.env.BITCOIN_RPC_HOST || 'bitcoin';
const BITCOIN_RPC_PORT = Number(process.env.BITCOIN_RPC_PORT || 18443);
const BITCOIN_RPC_USER = process.env.BITCOIN_RPC_USER || 'admin1';
const BITCOIN_RPC_PASSWORD = process.env.BITCOIN_RPC_PASSWORD || '123';
const UPSTREAM_ESPLORA = process.env.UPSTREAM_ESPLORA || 'http://mempool_web';

const TXID_RAW_PATH = /^\/api\/tx\/([0-9a-f]{64})\/raw$/i;
const TXID_JSON_PATH = /^\/api\/tx\/([0-9a-f]{64})$/i;
const TXID_OUTSPEND_PATH = /^\/api\/tx\/([0-9a-f]{64})\/outspend\/(\d+)$/i;
const TXID_STATUS_PATH = /^\/api\/tx\/([0-9a-f]{64})\/status$/i;
const TXID_MERKLE_PROOF_PATH = /^\/api\/tx\/([0-9a-f]{64})\/merkle-proof$/i;
const TIP_HEIGHT_PATH = '/api/blocks/tip/height';
const TIP_HASH_PATH = '/api/blocks/tip/hash';
const BLOCK_HEIGHT_PATH = /^\/api\/block-height\/(\d+)$/;
const BLOCKS_PAGE_PATH = /^\/api\/blocks(?:\/(\d+))?$/;
const SCRIPTHASH_TXS_PATH =
  /^\/api\/scripthash\/[0-9a-f]{64}\/txs(?:\/chain\/[0-9a-f]{64}|\/mempool)?$/i;
const ADDRESS_UTXO_PATH = /^\/api\/address\/([A-Za-z0-9]{14,120})\/utxo$/;
const TXS_PACKAGE_PATH = '/api/txs/package';
const TX_BROADCAST_PATH = '/api/tx';

/** Match mempool_web CORS so browser WASM can fetch from the Vite dev origin. */
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers':
    'Accept,Authorization,Cache-Control,Content-Type,DNT,If-Modified-Since,Keep-Alive,Origin,User-Agent,X-Requested-With',
  'Access-Control-Expose-Headers': 'X-Total-Count,X-Mempool-Auth',
};

function withCorsHeaders(headers = {}) {
  return { ...CORS_HEADERS, ...headers };
}

function sendOptionsPreflight(res) {
  res.writeHead(204, withCorsHeaders());
  res.end();
}

const BITCOIN_RPC_AUTH = Buffer.from(
  `${BITCOIN_RPC_USER}:${BITCOIN_RPC_PASSWORD}`,
).toString('base64');

let rpcRequestId = 0;

/**
 * Bitcoin Core JSON-RPC error codes (see bitcoind `rpc/protocol.h`).
 * `getrawtransaction` / `getmempoolentry` signal a missing tx with -5; -8 is treated
 * the same for robustness when bitcoind returns it for unknown txids.
 */
const BITCOIN_RPC_INVALID_ADDRESS_OR_KEY = -5;
const BITCOIN_RPC_INVALID_PARAMETER = -8;

function isBitcoinRpcNotFound(error) {
  return (
    error?.code === BITCOIN_RPC_INVALID_ADDRESS_OR_KEY ||
    error?.code === BITCOIN_RPC_INVALID_PARAMETER ||
    String(error?.message || '')
      .toLowerCase()
      .includes('no such mempool or blockchain transaction')
  );
}

async function bitcoinRpc(method, params = []) {
  const response = await fetch(`http://${BITCOIN_RPC_HOST}:${BITCOIN_RPC_PORT}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Basic ${BITCOIN_RPC_AUTH}`,
    },
    body: JSON.stringify({
      jsonrpc: '1.0',
      id: `esplora-gateway-${++rpcRequestId}`,
      method,
      params,
    }),
  });

  const payload = await response.json();
  if (payload.error) {
    const error = new Error(payload.error.message || 'bitcoin RPC failed');
    error.code = payload.error.code;
    throw error;
  }

  if (!response.ok) {
    throw new Error(`bitcoind RPC HTTP ${response.status}`);
  }

  return payload.result;
}

async function bitcoinGetRawTransactionVerbose(txid) {
  try {
    return await bitcoinRpc('getrawtransaction', [txid, true]);
  } catch (error) {
    if (isBitcoinRpcNotFound(error)) {
      return null;
    }
    throw error;
  }
}

async function bitcoinTxInMempool(txid) {
  try {
    await bitcoinRpc('getmempoolentry', [txid]);
    return true;
  } catch (error) {
    if (isBitcoinRpcNotFound(error)) {
      return false;
    }
    throw error;
  }
}

/** True when bitcoind has the tx in mempool or an active chain block (relay signal). */
async function bitcoinTxOnNetwork(txid) {
  if (await bitcoinTxInMempool(txid)) {
    return true;
  }
  const verbose = await bitcoinGetRawTransactionVerbose(txid);
  return verbose != null && typeof verbose.confirmations === 'number' && verbose.confirmations > 0;
}

async function bitcoinGetRawTransactionHexOnNetwork(txid) {
  if (!(await bitcoinTxOnNetwork(txid))) {
    return null;
  }
  try {
    return await bitcoinRpc('getrawtransaction', [txid, false]);
  } catch (error) {
    if (isBitcoinRpcNotFound(error)) {
      return null;
    }
    throw error;
  }
}

/**
 * Bitcoind's view of a tx the node actually has.
 * `null` when the tx is absent (virtual-tree stub, wallet-only, unknown).
 * Mempool and 0-conf chain txs are `{ confirmed: false }`.
 */
async function bitcoinAuthoritativeStatus(txid) {
  const verbose = await bitcoinGetRawTransactionVerbose(txid);
  if (verbose == null) {
    return null;
  }
  if (
    typeof verbose.confirmations !== 'number' ||
    verbose.confirmations <= 0 ||
    verbose.blockhash == null
  ) {
    return { confirmed: false };
  }

  let blockHeight = verbose.blockheight;
  if (typeof blockHeight !== 'number') {
    const header = await bitcoinRpc('getblockheader', [verbose.blockhash]);
    blockHeight = header.height;
  }

  return {
    confirmed: true,
    block_height: blockHeight,
    block_hash: verbose.blockhash,
    block_time: verbose.blocktime ?? verbose.time ?? null,
  };
}

/**
 * Bark's Esplora client reads confirmation from `GET /tx/:txid` (`status.block_height`),
 * not from `/status`. Electrum leaves that field false after the tx is mined, and can
 * keep `confirmed: true` after `invalidateblock`. Whenever bitcoind has the tx, its
 * status replaces `status` on the upstream JSON.
 */
async function handleTxJson(req, res, txid) {
  if (req.method === 'OPTIONS') {
    sendOptionsPreflight(res);
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, withCorsHeaders({ 'Content-Type': 'text/plain; charset=utf-8' }));
    res.end('Method Not Allowed');
    return;
  }

  const upstreamUrl = new URL(`/api/tx/${txid}`, UPSTREAM_ESPLORA);
  let upstream;
  try {
    upstream = await fetch(upstreamUrl);
  } catch (error) {
    console.error(`GET /api/tx/${txid} upstream error:`, error.message);
    res.writeHead(502, withCorsHeaders({ 'Content-Type': 'text/plain; charset=utf-8' }));
    res.end('Bad Gateway');
    return;
  }

  const rawBody = Buffer.from(await upstream.arrayBuffer());
  if (!upstream.ok) {
    const fromBitcoind = await esploraTxJsonFromBitcoind(txid);
    if (fromBitcoind != null) {
      sendJson(res, 200, fromBitcoind);
      return;
    }
    res.writeHead(
      upstream.status,
      withCorsHeaders({
        'Content-Type': upstream.headers.get('content-type') || 'application/json',
        'Content-Length': String(rawBody.length),
      }),
    );
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    res.end(rawBody);
    return;
  }

  let parsed;
  try {
    parsed = JSON.parse(rawBody.toString('utf8'));
  } catch (error) {
    console.error(`GET /api/tx/${txid} is not JSON:`, error.message);
    res.writeHead(502, withCorsHeaders({ 'Content-Type': 'text/plain; charset=utf-8' }));
    res.end('Upstream transaction JSON is invalid');
    return;
  }

  try {
    const status = await bitcoinAuthoritativeStatus(txid);
    if (status != null) {
      parsed.status = status;
    }
  } catch (error) {
    console.error(`GET /api/tx/${txid} bitcoind status error:`, error.message);
    res.writeHead(500, withCorsHeaders({ 'Content-Type': 'text/plain; charset=utf-8' }));
    res.end('Failed to get transaction status');
    return;
  }

  const body = JSON.stringify(parsed);
  res.writeHead(
    200,
    withCorsHeaders({
      'Content-Type': 'application/json',
      'Content-Length': String(Buffer.byteLength(body)),
    }),
  );
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  res.end(body);
}

/**
 * Bark asks `GET /tx/:txid/outspend/:vout` for the exit anchor's child.
 * Electrum answers 404, so the exit stays `AwaitingConfirmation` after the
 * package is mined. Bitcoind's mempool lookup covers an unconfirmed child;
 * a short block scan covers a child already confirmed in or after the parent.
 */
async function handleTxOutspend(req, res, txid, vout) {
  if (req.method === 'OPTIONS') {
    sendOptionsPreflight(res);
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, withCorsHeaders({ 'Content-Type': 'text/plain; charset=utf-8' }));
    res.end('Method Not Allowed');
    return;
  }

  try {
    const unspent = await bitcoinRpc('gettxout', [txid, vout, true]);
    if (unspent != null) {
      sendJson(res, 200, { spent: false });
      return;
    }

    const mempoolSpend = await mempoolSpender(txid, vout);
    if (mempoolSpend != null) {
      sendJson(res, 200, mempoolSpend);
      return;
    }

    const confirmedSpend = await confirmedSpender(txid, vout);
    if (confirmedSpend != null) {
      sendJson(res, 200, confirmedSpend);
      return;
    }

    const parent = await bitcoinGetRawTransactionVerbose(txid);
    if (parent == null) {
      const body = 'No such mempool or blockchain transaction';
      res.writeHead(404, withCorsHeaders({ 'Content-Type': 'text/plain; charset=utf-8' }));
      res.end(req.method === 'HEAD' ? undefined : body);
      return;
    }

    sendJson(res, 200, { spent: false });
  } catch (error) {
    console.error(`GET /api/tx/${txid}/outspend/${vout} error:`, error.message);
    res.writeHead(500, withCorsHeaders({ 'Content-Type': 'text/plain; charset=utf-8' }));
    res.end('Failed to get output spend');
  }
}

async function mempoolSpender(txid, vout) {
  const rows = await bitcoinRpc('gettxspendingprevout', [[{ txid, vout: Number(vout) }]]);
  const row = Array.isArray(rows) ? rows[0] : null;
  if (row == null || typeof row.spendingtxid !== 'string') {
    return null;
  }
  const confirmed = await bitcoinAuthoritativeStatus(row.spendingtxid);
  return {
    spent: true,
    txid: row.spendingtxid,
    vin: row.spendingvin ?? 0,
    status: confirmed ?? { confirmed: false },
  };
}

async function confirmedSpender(txid, vout) {
  const parent = await bitcoinGetRawTransactionVerbose(txid);
  if (parent == null || typeof parent.blockhash !== 'string') {
    return null;
  }
  const startHeight =
    typeof parent.blockheight === 'number'
      ? parent.blockheight
      : (await bitcoinRpc('getblockheader', [parent.blockhash])).height;
  const tipHeight = await bitcoinRpc('getblockcount');
  const voutNumber = Number(vout);
  for (let height = startHeight; height <= tipHeight; height += 1) {
    const blockHash = await bitcoinRpc('getblockhash', [height]);
    const block = await bitcoinRpc('getblock', [blockHash, 2]);
    for (const transaction of block.tx) {
      const inputs = transaction.vin ?? [];
      for (let vin = 0; vin < inputs.length; vin += 1) {
        const input = inputs[vin];
        if (input.txid === txid && input.vout === voutNumber) {
          return {
            spent: true,
            txid: transaction.txid,
            vin,
            status: {
              confirmed: true,
              block_height: height,
              block_hash: blockHash,
              block_time: block.time,
            },
          };
        }
      }
    }
  }
  return null;
}

/**
 * Electrum often 404s `GET /tx/:txid` after the tx has left the mempool.
 * Bark then treats a confirmed offboard as missing and rebroadcasts it forever.
 * This is the Esplora JSON shape `get_tx_info` decodes, filled from bitcoind.
 */
async function esploraTxJsonFromBitcoind(txid) {
  const verbose = await bitcoinGetRawTransactionVerbose(txid);
  if (verbose == null) return null;
  const confirmed = await bitcoinAuthoritativeStatus(txid);
  const status = confirmed ?? { confirmed: false };
  const vin = (verbose.vin ?? []).map((input) => ({
    txid: input.txid ?? '0000000000000000000000000000000000000000000000000000000000000000',
    vout: input.vout ?? 0,
    prevout: null,
    scriptsig: input.scriptSig?.hex ?? '',
    witness: input.txinwitness ?? [],
    sequence: input.sequence ?? 0,
    is_coinbase: typeof input.coinbase === 'string',
  }));
  const vout = (verbose.vout ?? []).map((output) => ({
    value: Math.round(Number(output.value) * 1e8),
    scriptpubkey: output.scriptPubKey?.hex ?? '',
  }));
  const feeSats =
    typeof verbose.fee === 'number' ? Math.round(Math.abs(verbose.fee) * 1e8) : 0;
  return {
    txid: verbose.txid,
    version: verbose.version,
    locktime: verbose.locktime,
    vin,
    vout,
    size: verbose.size,
    weight: verbose.weight ?? verbose.vsize * 4,
    status,
    fee: feeSats,
  };
}

function proxyToUpstream(req, res) {
  const upstreamBase = new URL(UPSTREAM_ESPLORA);
  const requestUrl = new URL(req.url || '/', upstreamBase);

  const headers = { ...req.headers };
  headers.host = upstreamBase.host;
  delete headers.connection;
  delete headers['proxy-connection'];

  const proxyReq = http.request(
    {
      hostname: upstreamBase.hostname,
      port: upstreamBase.port || (upstreamBase.protocol === 'https:' ? 443 : 80),
      path: requestUrl.pathname + requestUrl.search,
      method: req.method,
      headers,
    },
    (proxyRes) => {
      res.writeHead(proxyRes.statusCode ?? 502, proxyRes.headers);
      proxyRes.pipe(res);
    },
  );

  proxyReq.on('error', (error) => {
    console.error('upstream proxy error:', error.message);
    if (!res.headersSent) {
      res.writeHead(502, withCorsHeaders({ 'Content-Type': 'text/plain; charset=utf-8' }));
    }
    res.end('Bad Gateway');
  });

  req.pipe(proxyReq);
}

async function handleRawTransaction(req, res, txid) {
  if (req.method === 'OPTIONS') {
    sendOptionsPreflight(res);
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, withCorsHeaders({ 'Content-Type': 'text/plain; charset=utf-8' }));
    res.end('Method Not Allowed');
    return;
  }

  try {
    const hex = await bitcoinGetRawTransactionHexOnNetwork(txid);
    if (hex == null) {
      res.writeHead(404, withCorsHeaders({ 'Content-Type': 'text/plain; charset=utf-8' }));
      res.end('No such mempool or blockchain transaction');
      return;
    }

    if (req.method === 'HEAD') {
      res.writeHead(
        200,
        withCorsHeaders({
          'Content-Type': 'application/octet-stream',
          'Content-Length': String(hex.length / 2),
        }),
      );
      res.end();
      return;
    }

    const rawBytes = Buffer.from(hex, 'hex');
    res.writeHead(
      200,
      withCorsHeaders({
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(rawBytes.length),
      }),
    );
    res.end(rawBytes);
  } catch (error) {
    console.error(`GET /api/tx/${txid}/raw error:`, error.message);
    res.writeHead(500, withCorsHeaders({ 'Content-Type': 'text/plain; charset=utf-8' }));
    res.end('Failed to get raw transaction');
  }
}

async function handleTxStatus(req, res, txid) {
  if (req.method === 'OPTIONS') {
    sendOptionsPreflight(res);
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, withCorsHeaders({ 'Content-Type': 'text/plain; charset=utf-8' }));
    res.end('Method Not Allowed');
    return;
  }

  try {
    const status = await bitcoinAuthoritativeStatus(txid);
    if (status != null) {
      const body = JSON.stringify(status);
      if (req.method === 'HEAD') {
        res.writeHead(
          200,
          withCorsHeaders({
            'Content-Type': 'application/json',
            'Content-Length': String(Buffer.byteLength(body)),
          }),
        );
        res.end();
        return;
      }
      res.writeHead(
        200,
        withCorsHeaders({
          'Content-Type': 'application/json',
          'Content-Length': String(Buffer.byteLength(body)),
        }),
      );
      res.end(body);
      return;
    }
  } catch (error) {
    console.error(`GET /api/tx/${txid}/status bitcoind error:`, error.message);
    res.writeHead(500, withCorsHeaders({ 'Content-Type': 'text/plain; charset=utf-8' }));
    res.end('Failed to get transaction status');
    return;
  }

  proxyToUpstream(req, res);
}

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function sendPlain(res, statusCode, text, method = 'GET') {
  const body = String(text);
  res.writeHead(
    statusCode,
    withCorsHeaders({
      'Content-Type': 'text/plain; charset=utf-8',
      'Content-Length': String(Buffer.byteLength(body)),
    }),
  );
  if (method === 'HEAD') {
    res.end();
    return;
  }
  res.end(body);
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(
    statusCode,
    withCorsHeaders({
      'Content-Type': 'application/json',
      'Content-Length': String(Buffer.byteLength(body)),
    }),
  );
  res.end(body);
}

/**
 * Esplora `POST /txs/package` is a JSON array of raw tx hex. Bark's board drive
 * broadcasts the funding transaction this way. mempool's electrum backend answers
 * with a generic submitpackage RPC error, so the gateway calls bitcoind directly
 * and returns Core's result object (`package_msg`, `tx-results`).
 */
async function handleTxsPackage(req, res) {
  if (req.method === 'OPTIONS') {
    sendOptionsPreflight(res);
    return;
  }

  if (req.method !== 'POST') {
    res.writeHead(405, withCorsHeaders({ 'Content-Type': 'text/plain; charset=utf-8' }));
    res.end('Method Not Allowed');
    return;
  }

  try {
    const rawBody = await readRequestBody(req);
    const parsed = JSON.parse(rawBody);
    const hexesAreRawTransactions =
      Array.isArray(parsed) &&
      parsed.length > 0 &&
      parsed.every((txHex) => typeof txHex === 'string' && /^[0-9a-fA-F]+$/.test(txHex));
    if (!hexesAreRawTransactions) {
      sendJson(res, 400, { error: 'expected a JSON array of raw transaction hex' });
      return;
    }

    const packageResult = await bitcoinRpc('submitpackage', [parsed]);
    sendJson(res, 200, packageResult);
  } catch (error) {
    console.error('POST /api/txs/package error:', error.message);
    sendJson(res, 400, { error: error.message || 'submitpackage failed' });
  }
}

/**
 * Esplora `POST /tx` is raw transaction hex, and the response body is the txid.
 * mempool electrum answers `sendrawtransaction` with a generic RPC error, so Bark
 * offboard and exit broadcasts never land. This calls bitcoind and returns its message.
 */
async function handleTxBroadcast(req, res) {
  if (req.method === 'OPTIONS') {
    sendOptionsPreflight(res);
    return;
  }

  if (req.method !== 'POST') {
    res.writeHead(405, withCorsHeaders({ 'Content-Type': 'text/plain; charset=utf-8' }));
    res.end('Method Not Allowed');
    return;
  }

  try {
    const rawBody = (await readRequestBody(req)).trim();
    if (!/^[0-9a-fA-F]+$/.test(rawBody)) {
      const body = 'expected raw transaction hex';
      res.writeHead(
        400,
        withCorsHeaders({
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Length': String(Buffer.byteLength(body)),
        }),
      );
      res.end(body);
      return;
    }

    const txid = await bitcoinRpc('sendrawtransaction', [rawBody]);
    const body = String(txid);
    res.writeHead(
      200,
      withCorsHeaders({
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Length': String(Buffer.byteLength(body)),
      }),
    );
    res.end(body);
  } catch (error) {
    console.error('POST /api/tx error:', error.message);
    const body = error.message || 'sendrawtransaction failed';
    res.writeHead(
      400,
      withCorsHeaders({
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Length': String(Buffer.byteLength(body)),
      }),
    );
    res.end(body);
  }
}

/**
 * Mempool returns HTTP 500 for many regtest txs; rust-esplora-client retries 500 six
 * times with backoff. bitcoin-codex-arkade treats 404/500 as "no merkle proof" and falls back
 * to /status — answer 404 immediately so progress polls stay fast.
 */
async function handleTxMerkleProof(req, res, txid) {
  if (req.method === 'OPTIONS') {
    sendOptionsPreflight(res);
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, withCorsHeaders({ 'Content-Type': 'text/plain; charset=utf-8' }));
    res.end('Method Not Allowed');
    return;
  }

  const body = JSON.stringify({
    error: 'No such mempool or blockchain transaction',
  });
  if (req.method === 'HEAD') {
    res.writeHead(
      404,
      withCorsHeaders({
        'Content-Type': 'application/json',
        'Content-Length': String(Buffer.byteLength(body)),
      }),
    );
    res.end();
    return;
  }

  res.writeHead(
    404,
    withCorsHeaders({
      'Content-Type': 'application/json',
      'Content-Length': String(Buffer.byteLength(body)),
    }),
  );
  res.end(body);
}

async function handleTipHeight(req, res) {
  if (req.method === 'OPTIONS') {
    sendOptionsPreflight(res);
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, withCorsHeaders({ 'Content-Type': 'text/plain; charset=utf-8' }));
    res.end('Method Not Allowed');
    return;
  }

  try {
    const height = await bitcoinRpc('getblockcount');
    const body = String(height);
    res.writeHead(
      200,
      withCorsHeaders({
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Length': String(Buffer.byteLength(body)),
      }),
    );
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    res.end(body);
  } catch (error) {
    console.error('GET /api/blocks/tip/height bitcoind error:', error.message);
    res.writeHead(500, withCorsHeaders({ 'Content-Type': 'text/plain; charset=utf-8' }));
    res.end('Failed to get block count');
  }
}

function rejectUnlessRead(req, res) {
  if (req.method === 'OPTIONS') {
    sendOptionsPreflight(res);
    return 'options';
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, withCorsHeaders({ 'Content-Type': 'text/plain; charset=utf-8' }));
    res.end('Method Not Allowed');
    return 'rejected';
  }
  return 'read';
}

async function handleTipHash(req, res) {
  if (rejectUnlessRead(req, res) !== 'read') {
    return;
  }
  try {
    const hash = await bitcoinRpc('getbestblockhash');
    sendPlain(res, 200, hash, req.method);
  } catch (error) {
    console.error('GET /api/blocks/tip/hash bitcoind error:', error.message);
    sendPlain(res, 500, 'Failed to get best block hash');
  }
}

async function handleBlockHeight(req, res, height) {
  if (rejectUnlessRead(req, res) !== 'read') {
    return;
  }
  try {
    const hash = await bitcoinRpc('getblockhash', [height]);
    sendPlain(res, 200, hash, req.method);
  } catch (error) {
    if (isBitcoinRpcNotFound(error)) {
      sendPlain(res, 404, 'Block height out of range', req.method);
      return;
    }
    console.error(`GET /api/block-height/${height} bitcoind error:`, error.message);
    sendPlain(res, 500, 'Failed to get block hash');
  }
}

async function handleBlocksPage(req, res, startHeight) {
  if (rejectUnlessRead(req, res) !== 'read') {
    return;
  }
  try {
    const tipHeight = await bitcoinRpc('getblockcount');
    const heights = blockHeightsForEsploraPage(tipHeight, startHeight);
    const blocks = [];
    for (const height of heights) {
      const hash = await bitcoinRpc('getblockhash', [height]);
      const block = await bitcoinRpc('getblock', [hash, 1]);
      blocks.push(esploraBlockInfoFromBitcoindBlock(block));
    }
    if (req.method === 'HEAD') {
      const body = JSON.stringify(blocks);
      res.writeHead(
        200,
        withCorsHeaders({
          'Content-Type': 'application/json',
          'Content-Length': String(Buffer.byteLength(body)),
        }),
      );
      res.end();
      return;
    }
    sendJson(res, 200, blocks);
  } catch (error) {
    console.error('GET /api/blocks bitcoind error:', error.message);
    sendPlain(res, 500, 'Failed to list blocks');
  }
}

async function overlayScripthashStatuses(txs) {
  if (!Array.isArray(txs)) {
    return txs;
  }
  const statusByTxid = new Map();
  for (const tx of txs) {
    if (tx == null || typeof tx.txid !== 'string') {
      continue;
    }
    try {
      const status = await bitcoinAuthoritativeStatus(tx.txid);
      if (status != null) {
        statusByTxid.set(tx.txid, status);
      }
    } catch (error) {
      console.error(`scripthash status overlay failed for ${tx.txid}:`, error.message);
    }
  }
  return applyAuthoritativeStatuses(txs, statusByTxid);
}

async function handleScripthashTxs(req, res) {
  if (rejectUnlessRead(req, res) !== 'read') {
    return;
  }
  const upstreamBase = new URL(UPSTREAM_ESPLORA);
  const requestUrl = new URL(req.url || '/', upstreamBase);
  let upstream;
  try {
    upstream = await fetch(requestUrl);
  } catch (error) {
    console.error('scripthash upstream failed:', error.message);
    sendPlain(res, 502, 'Bad Gateway');
    return;
  }
  const body = Buffer.from(await upstream.arrayBuffer());
  if (!upstream.ok) {
    res.writeHead(
      upstream.status,
      withCorsHeaders({
        'Content-Type': upstream.headers.get('content-type') || 'application/json',
        'Content-Length': String(body.length),
      }),
    );
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    res.end(body);
    return;
  }
  let parsed;
  try {
    parsed = JSON.parse(body.toString('utf8'));
  } catch (error) {
    console.error('scripthash upstream was not JSON:', error.message);
    sendPlain(res, 502, 'Upstream scripthash response was not JSON');
    return;
  }
  const overlaid = await overlayScripthashStatuses(parsed);
  if (req.method === 'HEAD') {
    const encoded = JSON.stringify(overlaid);
    res.writeHead(
      200,
      withCorsHeaders({
        'Content-Type': 'application/json',
        'Content-Length': String(Buffer.byteLength(encoded)),
      }),
    );
    res.end();
    return;
  }
  sendJson(res, 200, overlaid);
}

const ADDRESS_UTXO_CACHE_MS = 500;
const MEMPOOL_DECODE_LIMIT = 40;
const addressUtxoCache = new Map();
const blockTimeByHash = new Map();
let addressUtxoScanChain = Promise.resolve();

function enqueueAddressUtxoScan(task) {
  const run = addressUtxoScanChain.then(task, task);
  addressUtxoScanChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function blockTimeForHash(blockHash) {
  const cached = blockTimeByHash.get(blockHash);
  if (cached != null) return cached;
  const header = await bitcoinRpc('getblockheader', [blockHash]);
  blockTimeByHash.set(blockHash, header.time);
  return header.time;
}

async function scantxoutsetForDescriptor(descriptor) {
  try {
    return await bitcoinRpc('scantxoutset', ['start', [descriptor]]);
  } catch (error) {
    const message = String(error?.message || '').toLowerCase();
    if (!message.includes('already in progress')) throw error;
    await bitcoinRpc('scantxoutset', ['abort']);
    return await bitcoinRpc('scantxoutset', ['start', [descriptor]]);
  }
}

async function decodedMempoolTransactions() {
  const txids = await bitcoinRpc('getrawmempool', [false]);
  if (!Array.isArray(txids) || txids.length === 0) return [];
  if (txids.length > MEMPOOL_DECODE_LIMIT) {
    console.warn(
      `address utxo lookup skipped ${txids.length} mempool txs (limit ${MEMPOOL_DECODE_LIMIT})`,
    );
    return [];
  }
  const transactions = [];
  for (const txid of txids) {
    const verbose = await bitcoinGetRawTransactionVerbose(txid);
    if (verbose != null) transactions.push(verbose);
  }
  return transactions;
}

async function loadAddressUtxosFromBitcoind(address) {
  const descriptorInfo = await bitcoinRpc('getdescriptorinfo', [`addr(${address})`]);
  const scan = await scantxoutsetForDescriptor(descriptorInfo.descriptor);
  if (!scan?.success) {
    throw new Error('scantxoutset did not finish');
  }
  const unspents = scan.unspents ?? [];
  const times = new Map();
  for (const unspent of unspents) {
    if (unspent.blockhash == null || times.has(unspent.blockhash)) continue;
    times.set(unspent.blockhash, await blockTimeForHash(unspent.blockhash));
  }
  const mempoolTransactions = await decodedMempoolTransactions();
  return esploraUtxosForAddress({
    address,
    unspents,
    mempoolTransactions,
    blockTimeByHash: times,
  });
}

async function addressUtxosFromBitcoind(address) {
  const cached = addressUtxoCache.get(address);
  if (cached && Date.now() - cached.at < ADDRESS_UTXO_CACHE_MS) {
    return cached.utxos;
  }
  return enqueueAddressUtxoScan(async () => {
    const again = addressUtxoCache.get(address);
    if (again && Date.now() - again.at < ADDRESS_UTXO_CACHE_MS) {
      return again.utxos;
    }
    const utxos = await loadAddressUtxosFromBitcoind(address);
    addressUtxoCache.set(address, { at: Date.now(), utxos });
    return utxos;
  });
}

async function handleAddressUtxo(req, res, address) {
  if (req.method === 'OPTIONS') {
    sendOptionsPreflight(res);
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, withCorsHeaders({ 'Content-Type': 'text/plain; charset=utf-8' }));
    res.end('Method Not Allowed');
    return;
  }

  try {
    const utxos = await addressUtxosFromBitcoind(address);
    if (req.method === 'HEAD') {
      const body = JSON.stringify(utxos);
      res.writeHead(
        200,
        withCorsHeaders({
          'Content-Type': 'application/json',
          'Content-Length': String(Buffer.byteLength(body)),
        }),
      );
      res.end();
      return;
    }
    sendJson(res, 200, utxos);
  } catch (error) {
    console.error(`GET /api/address/${address}/utxo bitcoind error:`, error.message);
    sendJson(res, 502, { error: 'bitcoind address utxo lookup failed' });
  }
}

const server = http.createServer((req, res) => {
  const pathname = new URL(req.url || '/', 'http://localhost').pathname;
  if (pathname === TIP_HEIGHT_PATH) {
    void handleTipHeight(req, res);
    return;
  }

  if (pathname === TIP_HASH_PATH) {
    void handleTipHash(req, res);
    return;
  }

  const blockHeightMatch = BLOCK_HEIGHT_PATH.exec(pathname);
  if (blockHeightMatch) {
    void handleBlockHeight(req, res, Number(blockHeightMatch[1]));
    return;
  }

  const blocksPageMatch = BLOCKS_PAGE_PATH.exec(pathname);
  if (blocksPageMatch) {
    const startHeight = blocksPageMatch[1] == null ? null : Number(blocksPageMatch[1]);
    void handleBlocksPage(req, res, startHeight);
    return;
  }

  if (SCRIPTHASH_TXS_PATH.test(pathname)) {
    void handleScripthashTxs(req, res);
    return;
  }

  const rawMatch = TXID_RAW_PATH.exec(pathname);
  if (rawMatch) {
    void handleRawTransaction(req, res, rawMatch[1].toLowerCase());
    return;
  }

  const outspendMatch = TXID_OUTSPEND_PATH.exec(pathname);
  if (outspendMatch) {
    void handleTxOutspend(req, res, outspendMatch[1].toLowerCase(), Number(outspendMatch[2]));
    return;
  }

  const txJsonMatch = TXID_JSON_PATH.exec(pathname);
  if (txJsonMatch) {
    void handleTxJson(req, res, txJsonMatch[1].toLowerCase());
    return;
  }

  const statusMatch = TXID_STATUS_PATH.exec(pathname);
  if (statusMatch) {
    void handleTxStatus(req, res, statusMatch[1].toLowerCase());
    return;
  }

  const merkleProofMatch = TXID_MERKLE_PROOF_PATH.exec(pathname);
  if (merkleProofMatch) {
    void handleTxMerkleProof(req, res, merkleProofMatch[1].toLowerCase());
    return;
  }

  if (pathname === TXS_PACKAGE_PATH) {
    void handleTxsPackage(req, res);
    return;
  }

  if (pathname === TX_BROADCAST_PATH) {
    void handleTxBroadcast(req, res);
    return;
  }

  const addressUtxoMatch = ADDRESS_UTXO_PATH.exec(pathname);
  if (addressUtxoMatch) {
    void handleAddressUtxo(req, res, addressUtxoMatch[1]);
    return;
  }

  proxyToUpstream(req, res);
});

const isDirectRun =
  process.argv[1] != null && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  server.listen(PORT, () => {
    console.log(
      `esplora-gateway listening on :${PORT} (upstream=${UPSTREAM_ESPLORA}, bitcoind=${BITCOIN_RPC_HOST}:${BITCOIN_RPC_PORT})`,
    );
  });
}
