import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  applyAuthoritativeStatuses,
  authoritativeStatusesForHistory,
  blockHeightsForEsploraPage,
  esploraBlockInfoFromBitcoindBlock,
} from './chain-view.mjs'

const BLOCK_HASH = 'ab'.repeat(32)
const PREV_HASH = 'cd'.repeat(32)

describe('esploraBlockInfoFromBitcoindBlock', () => {
  it('maps a verbosity-1 block and converts compact bits to an integer', () => {
    const info = esploraBlockInfoFromBitcoindBlock({
      hash: BLOCK_HASH,
      height: 174,
      version: 536870912,
      time: 1_797_265_608,
      nTx: 2,
      size: 300,
      weight: 800,
      merkleroot: 'ef'.repeat(32),
      previousblockhash: PREV_HASH,
      mediantime: 1_797_265_000,
      nonce: 7,
      bits: '1d00ffff',
      difficulty: 1,
    })

    assert.equal(info.id, BLOCK_HASH)
    assert.equal(info.height, 174)
    assert.equal(info.tx_count, 2)
    assert.equal(info.timestamp, 1_797_265_608)
    assert.equal(info.bits, 0x1d00ffff)
    assert.equal(info.previousblockhash, PREV_HASH)
  })

  it('sends previousblockhash null on the genesis block', () => {
    const info = esploraBlockInfoFromBitcoindBlock({
      hash: BLOCK_HASH,
      height: 0,
      version: 1,
      time: 1,
      nTx: 1,
      size: 100,
      weight: 400,
      merkleroot: 'ef'.repeat(32),
      mediantime: 1,
      nonce: 0,
      bits: '207fffff',
      difficulty: 1,
    })
    assert.equal(info.previousblockhash, null)
  })
})

describe('blockHeightsForEsploraPage', () => {
  it('returns the ten newest heights from the tip', () => {
    assert.deepEqual(blockHeightsForEsploraPage(12, null), [12, 11, 10, 9, 8, 7, 6, 5, 4, 3])
  })

  it('walks backward from a start height and stops at genesis', () => {
    assert.deepEqual(blockHeightsForEsploraPage(4, 2), [2, 1, 0])
  })

  it('clamps a start height above the tip', () => {
    assert.deepEqual(blockHeightsForEsploraPage(3, 99), [3, 2, 1, 0])
  })
})

describe('applyAuthoritativeStatuses', () => {
  it('replaces status for txs bitcoind knows and leaves the rest', () => {
    const confirmed = {
      confirmed: true,
      block_height: 171,
      block_hash: BLOCK_HASH,
      block_time: 1_797_265_608,
    }
    const txs = applyAuthoritativeStatuses(
      [
        { txid: 'aa', status: { confirmed: false }, fee: 1 },
        { txid: 'bb', status: { confirmed: false } },
      ],
      new Map([['aa', confirmed]]),
    )
    assert.deepEqual(txs[0].status, confirmed)
    assert.equal(txs[0].fee, 1)
    assert.deepEqual(txs[1].status, { confirmed: false })
  })

  it('returns a non-array body unchanged', () => {
    const body = { error: 'nope' }
    assert.equal(applyAuthoritativeStatuses(body, new Map()), body)
  })
})

describe('authoritativeStatusesForHistory', () => {
  it('skips txs bitcoind does not have', async () => {
    const statuses = await authoritativeStatusesForHistory(
      [{ txid: 'aa' }, { txid: 'bb' }, { txid: 1 }, null],
      async (txid) => (txid === 'aa' ? { confirmed: false } : null),
    )
    assert.equal(statuses.get('aa').confirmed, false)
    assert.equal(statuses.has('bb'), false)
  })

  it('fails the page when a bitcoind lookup throws', async () => {
    await assert.rejects(
      () =>
        authoritativeStatusesForHistory(
          [{ txid: 'aa' }, { txid: 'bb' }],
          async (txid) => {
            if (txid === 'bb') {
              throw new Error('rpc down')
            }
            return { confirmed: true, block_height: 171 }
          },
        ),
      /scripthash status overlay failed for bb: rpc down/,
    )
  })
})
