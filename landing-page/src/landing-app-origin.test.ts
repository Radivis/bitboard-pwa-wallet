import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { landingAppOrigin } from './landing-app-origin.ts';

const LEGACY_APP_ORIGIN = 'https://app.bitboard-wallet.com';
const BITCOIN_CODEX_APP_ORIGIN = 'https://app.bitcoin-codex.com';

describe('landingAppOrigin', () => {
  it('keeps existing visitors on the bitboard app', () => {
    assert.equal(landingAppOrigin('bitboard-wallet.com'), LEGACY_APP_ORIGIN);
    assert.equal(landingAppOrigin('www.bitboard-wallet.com'), LEGACY_APP_ORIGIN);
  });

  it('sends visitors of the new marketing domain to the bitcoin-codex app', () => {
    assert.equal(landingAppOrigin('bitcoin-codex.com'), BITCOIN_CODEX_APP_ORIGIN);
    assert.equal(landingAppOrigin('www.bitcoin-codex.com'), BITCOIN_CODEX_APP_ORIGIN);
    assert.equal(landingAppOrigin('Bitcoin-Codex.com'), BITCOIN_CODEX_APP_ORIGIN);
  });

  it('keeps local and unknown hosts on the legacy app', () => {
    assert.equal(landingAppOrigin('localhost'), LEGACY_APP_ORIGIN);
    assert.equal(landingAppOrigin(''), LEGACY_APP_ORIGIN);
  });
});
