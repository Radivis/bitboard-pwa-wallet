import { proxy } from 'comlink'
import { isE2eNwcMockBuild } from '@/lib/lightning/e2e-nwc-mock-env'
import { ensureE2eNwcMockControl, runE2eNwcMock } from '@/lib/lightning/e2e-nwc-mock'

let e2eMockHostReady = false

/** Called when the lightning worker is terminated so the next worker gets a host. */
export function resetLightningE2eMockHost(): void {
  e2eMockHostReady = false
}

/**
 * Publishes `window.__E2E_NWC__` and lets the lightning worker run the page mock.
 * No-op unless this dev build was started with the e2e NWC mock flag.
 */
export async function ensureLightningE2eMockHost(): Promise<void> {
  if (!isE2eNwcMockBuild() || e2eMockHostReady) return
  const { getLightningWorker } = await import('@/workers/lightning/factory')
  ensureE2eNwcMockControl()
  await getLightningWorker().setE2eNwcMockHost(
    proxy({
      run: (call) => runE2eNwcMock(call),
    }),
  )
  e2eMockHostReady = true
}
