/** Existing wallets live on this origin. IndexedDB does not follow a domain change. */
export const LEGACY_APP_ORIGIN = 'https://app.bitboard-wallet.com';

/** New visitors on the bitcoin-codex marketing site open the app here. */
export const BITCOIN_CODEX_APP_ORIGIN = 'https://app.bitcoin-codex.com';

const BITCOIN_CODEX_MARKETING_HOSTNAMES = new Set([
  'bitcoin-codex.com',
  'www.bitcoin-codex.com',
]);

/**
 * Where "Open App" (and the other in-app links on the landing page) should go.
 *
 * `bitboard-wallet.com` still points at the legacy app so existing users reach
 * the origin that holds their data. `bitcoin-codex.com` points at the new app.
 * Any other host, including local dev, keeps the legacy origin.
 */
export function landingAppOrigin(hostname: string): string {
  const normalizedHostname = hostname.trim().toLowerCase();
  if (BITCOIN_CODEX_MARKETING_HOSTNAMES.has(normalizedHostname)) {
    return BITCOIN_CODEX_APP_ORIGIN;
  }
  return LEGACY_APP_ORIGIN;
}
