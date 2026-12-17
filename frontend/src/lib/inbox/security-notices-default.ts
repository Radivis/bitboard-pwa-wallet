type SecurityNoticesDefaultEnv = {
  DEV?: boolean
  VITE_E2E_SECURITY_NOTICES?: string
}

/**
 * Security notices default on for the product. Playwright's dev server sets
 * `VITE_E2E_SECURITY_NOTICES=false` so a fresh test profile does not open the
 * Nostr worker or contact the notice relays. A production build ignores the
 * variable, so it cannot ship notices turned off.
 */
export function securityNoticesEnabledByDefault(env: SecurityNoticesDefaultEnv): boolean {
  if (env.DEV && env.VITE_E2E_SECURITY_NOTICES === 'false') return false
  return true
}
