/** Response header sent by a Vite dev server started with `VITE_E2E_SECURITY_NOTICES=false`. */
export const E2E_SECURITY_NOTICES_DISABLED_RESPONSE_HEADER =
  'x-bitcoin-codex-e2e-security-notices-disabled'

/** Response header sent by a Vite dev server started with `VITE_E2E_ARKADE_REGTEST=true`. */
export const E2E_ARKADE_REGTEST_RESPONSE_HEADER = 'x-bitcoin-codex-e2e-arkade-regtest'

/** Response header sent by a Vite dev server started with `VITE_E2E_BARK_REGTEST=true`. */
export const E2E_BARK_REGTEST_RESPONSE_HEADER = 'x-bitcoin-codex-e2e-bark-regtest'

export type RequiredDevServerFlag = {
  headerName: string
  envName: string
}

/**
 * Flags baked into the Vite bundle via `import.meta.env`. A server started
 * without them never installs the matching `window.__e2e*` helpers.
 */
export function requiredDevServerFlagsFromEnv(env: NodeJS.ProcessEnv): RequiredDevServerFlag[] {
  const required: RequiredDevServerFlag[] = []
  if (env.VITE_E2E_SECURITY_NOTICES === 'false') {
    required.push({
      headerName: E2E_SECURITY_NOTICES_DISABLED_RESPONSE_HEADER,
      envName: 'VITE_E2E_SECURITY_NOTICES=false',
    })
  }
  if (env.VITE_E2E_ARKADE_REGTEST === 'true') {
    required.push({
      headerName: E2E_ARKADE_REGTEST_RESPONSE_HEADER,
      envName: 'VITE_E2E_ARKADE_REGTEST',
    })
  }
  if (env.VITE_E2E_BARK_REGTEST === 'true') {
    required.push({
      headerName: E2E_BARK_REGTEST_RESPONSE_HEADER,
      envName: 'VITE_E2E_BARK_REGTEST',
    })
  }
  return required
}

export function devServerFlagResponseHeaders(env: NodeJS.ProcessEnv): Record<string, string> {
  const headers: Record<string, string> = {}
  for (const flag of requiredDevServerFlagsFromEnv(env)) {
    headers[flag.headerName] = 'true'
  }
  return headers
}

export function missingDevServerFlagNames(
  headers: { get(name: string): string | null },
  required: readonly RequiredDevServerFlag[],
): string[] {
  return required
    .filter((flag) => headers.get(flag.headerName) !== 'true')
    .map((flag) => flag.envName)
}
