/**
 * Create and import flow. It lives under `/wallet` but is not a dashboard route:
 * no unlock gate and no automatic hydration.
 */
export function pathnameIsWalletSetupRoute(pathname: string): boolean {
  return pathname === '/wallet/setup' || pathname.startsWith('/wallet/setup/')
}

/**
 * Wallet dashboard routes where automatic hydration (near-zero restore + bootstrap load) may start.
 * Start (`/`) is the app hub and does not hydrate. See docs/wallet-rail-lifecycle.md.
 */
export function pathnameIsWalletRoute(pathname: string): boolean {
  return pathname.startsWith('/wallet') && !pathnameIsWalletSetupRoute(pathname)
}
