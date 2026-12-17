/** Connection string the dev-only NWC mock recognizes. It is not a user secret. */
export const E2E_NWC_MOCK_CONNECTION_STRING = 'nostr+walletconnect://e2e-mock'

/** True in the Vite dev server when Playwright asked for the in-memory NWC mock. */
export function isE2eNwcMockBuild(): boolean {
  return import.meta.env.VITE_E2E_NWC_MOCK === 'true' && import.meta.env.DEV
}
