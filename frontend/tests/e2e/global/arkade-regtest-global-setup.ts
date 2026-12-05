import { waitForArkadeRegtestHealthy } from '../../../../scripts/arkade-regtest-health.mjs'
import { waitForBarkRegtestHealthy } from '../../../../scripts/bark-regtest-health.mjs'
import {
  missingDevServerFlagNames,
  requiredDevServerFlagsFromEnv,
} from '../../../src/lib/e2e/dev-server-flag-headers'
import { E2E_DEV_SERVER_ORIGIN } from '../e2e-dev-server'

async function assertDevServerWasStartedWithRequiredFlags(): Promise<void> {
  const required = requiredDevServerFlagsFromEnv(process.env)
  if (required.length === 0) return

  const response = await fetch(E2E_DEV_SERVER_ORIGIN)
  const missing = missingDevServerFlagNames(response.headers, required)
  if (missing.length === 0) return

  throw new Error(
    `Dev server at ${E2E_DEV_SERVER_ORIGIN} was not started with ${missing.join(', ')}. ` +
      'Playwright reused that process, so the page never installs the regtest helpers ' +
      '(including __e2eGetOperatorTrustStatus). Stop the process on that port and run the test again.',
  )
}

export default async function globalSetup(): Promise<void> {
  await assertDevServerWasStartedWithRequiredFlags()
  if (process.env.REQUIRE_ARKADE_REGTEST === '1') {
    console.log(
      '[e2e globalSetup] waiting for arkade-regtest Docker (Esplora :7030/api + arkd :7070)…',
    )
    await waitForArkadeRegtestHealthy()
    console.log('[e2e globalSetup] arkade-regtest Docker is healthy.')
  }
  if (process.env.REQUIRE_BARK_REGTEST === '1') {
    console.log('[e2e globalSetup] waiting for bark-regtest (captaind :3535 + funded round wallet)…')
    await waitForBarkRegtestHealthy()
    console.log('[e2e globalSetup] bark-regtest is healthy.')
  }
}
