/**
 * CORS allowlist for the `/api/fiat-rates` Vercel handler. Reflect
 * `Access-Control-Allow-Origin` only for these origins (never `*`).
 *
 * **Keep in sync with `frontend/api/fiat-rates/[...path].ts`.** The handler inlines the same
 * logic on purpose — importing this module from `api/` broke serverless bundling (`includeFiles`
 * + cross-tree imports are unreliable on Vercel for this project). Update both files together.
 */
export const FIAT_RATES_PROXY_CORS_ALLOWED_ORIGINS_EXACT = [
  'https://bitboard-wallet.com',
  'https://bitcoin-codex.com',
  'https://app.bitboard-wallet.com',
  'https://app.bitcoin-codex.com',
  'https://bitcoin-codex-preview.vercel.app',
  'https://bitboard-preview.vercel.app',
] as const

/**
 * Deployment-specific preview hosts for the current project slug and the previous one:
 * `https://bitcoin-codex-{id}-radivis-projects.vercel.app`
 * `https://bitboard-pwa-wallet-{id}-radivis-projects.vercel.app`
 */
const FIAT_RATES_PROXY_CORS_PREVIEW_ORIGIN_RE =
  /^https:\/\/(?:bitcoin-codex|bitboard-pwa-wallet)-[a-z0-9]+-radivis-projects\.vercel\.app$/i

export function fiatRatesProxyCorsAllowedOrigin(
  originHeader: string | string[] | undefined,
): string | null {
  const requestOrigin =
    typeof originHeader === 'string'
      ? originHeader
      : Array.isArray(originHeader)
        ? originHeader[0]
        : undefined
  if (typeof requestOrigin !== 'string' || requestOrigin.length === 0) {
    return null
  }
  if (
    (FIAT_RATES_PROXY_CORS_ALLOWED_ORIGINS_EXACT as readonly string[]).includes(
      requestOrigin,
    )
  ) {
    return requestOrigin
  }
  if (FIAT_RATES_PROXY_CORS_PREVIEW_ORIGIN_RE.test(requestOrigin)) {
    return requestOrigin
  }
  return null
}
