/** Esplora block page size used by bdk_esplora `get_block_infos`. */
export const ESPLORA_BLOCK_PAGE_SIZE = 10

/**
 * Map bitcoind `getblock` verbosity 1 into the Esplora block summary BDK deserializes.
 * `bits` is a hex compact target on the RPC and an integer on the Esplora wire.
 */
export function esploraBlockInfoFromBitcoindBlock(block) {
  return {
    id: block.hash,
    height: block.height,
    version: block.version,
    timestamp: block.time,
    tx_count: block.nTx,
    size: block.size,
    weight: block.weight,
    merkle_root: block.merkleroot,
    previousblockhash: block.previousblockhash ?? null,
    mediantime: block.mediantime,
    nonce: block.nonce,
    bits: typeof block.bits === 'number' ? block.bits : Number.parseInt(block.bits, 16),
    difficulty: block.difficulty,
  }
}

/** Heights for one Esplora `/blocks` page, newest first, clamped to the tip. */
export function blockHeightsForEsploraPage(tipHeight, startHeight) {
  const newest =
    startHeight == null ? tipHeight : Math.min(Math.max(startHeight, 0), tipHeight)
  const heights = []
  for (
    let height = newest;
    height >= 0 && heights.length < ESPLORA_BLOCK_PAGE_SIZE;
    height -= 1
  ) {
    heights.push(height)
  }
  return heights
}

/**
 * Replace each history tx's `status` when bitcoind has an authoritative view.
 * Electrum often lists a mined tx with `confirmed: false`, so BDK keeps the
 * bumper output unconfirmed. Txs bitcoind does not know stay unchanged.
 */
export function applyAuthoritativeStatuses(txs, statusByTxid) {
  if (!Array.isArray(txs)) {
    return txs
  }
  return txs.map((tx) => {
    if (tx == null || typeof tx.txid !== 'string') {
      return tx
    }
    const status = statusByTxid.get(tx.txid)
    if (status == null) {
      return tx
    }
    return { ...tx, status }
  })
}

/**
 * Statuses bitcoind can assert for one history page.
 * `lookupStatus` returns null when the node has no such tx. A thrown lookup
 * fails the page so Electrum's unconfirmed status is not a successful sync.
 */
export async function authoritativeStatusesForHistory(txs, lookupStatus) {
  if (!Array.isArray(txs)) {
    return new Map()
  }
  const statusByTxid = new Map()
  for (const tx of txs) {
    if (tx == null || typeof tx.txid !== 'string') {
      continue
    }
    const status = await lookupStatusOrFailPage(tx.txid, lookupStatus)
    if (status != null) {
      statusByTxid.set(tx.txid, status)
    }
  }
  return statusByTxid
}

async function lookupStatusOrFailPage(txid, lookupStatus) {
  try {
    return await lookupStatus(txid)
  } catch (error) {
    const message = error?.message || String(error)
    throw new Error(`scripthash status overlay failed for ${txid}: ${message}`, { cause: error })
  }
}
