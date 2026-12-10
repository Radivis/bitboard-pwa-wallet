import { beforeEach, describe, expect, it, vi } from 'vitest'

const awaitLightningLoadQuiescence = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))
const awaitLightningSyncQuiescence = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))
const awaitLightningSaveQuiescence = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))
const abortArkadeSessionForNetworkSwitch = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))
const abortBarkSessionForNetworkSwitch = vi.hoisted(() => vi.fn())

vi.mock('@/lib/wallet/lifecycle/lightning-load-lifecycle-orchestrator', () => ({
  awaitLightningLoadQuiescence,
}))
vi.mock('@/lib/wallet/lifecycle/lightning-sync-lifecycle-orchestrator', () => ({
  awaitLightningSyncQuiescence,
}))
vi.mock('@/lib/wallet/lifecycle/lightning-save-lifecycle-orchestrator', () => ({
  awaitLightningSaveQuiescence,
}))
vi.mock('@/lib/arkade/arkade-session-service', () => ({
  abortArkadeSessionForNetworkSwitch,
}))
vi.mock('@/lib/bark/bark-session-service', () => ({
  abortBarkSessionForNetworkSwitch,
}))
vi.mock('@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator', () => ({
  awaitOnchainLoadQuiescence: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/lib/wallet/lifecycle/onchain-save-lifecycle-orchestrator', () => ({
  awaitOnchainSaveQuiescence: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/lib/wallet/lifecycle/arkade-load-lifecycle-orchestrator', () => ({
  awaitArkadeLoadQuiescence: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/lib/wallet/lifecycle/arkade-sync-lifecycle-orchestrator', () => ({
  awaitArkadeSyncQuiescence: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/lib/wallet/lifecycle/arkade-save-lifecycle-orchestrator', () => ({
  awaitArkadeSaveQuiescence: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/lib/wallet/lifecycle/bark-load-lifecycle-orchestrator', () => ({
  awaitBarkLoadQuiescence: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/lib/wallet/lifecycle/bark-sync-lifecycle-orchestrator', () => ({
  awaitBarkSyncQuiescence: vi.fn().mockResolvedValue(undefined),
}))

import { wrapUpRailsBeforeNetworkSwitch } from '@/lib/wallet/lifecycle/wrap-up-rails-for-network-switch'

describe('wrapUpRailsBeforeNetworkSwitch', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('leaves Lightning running while Arkade and Bark are aborted', async () => {
    await wrapUpRailsBeforeNetworkSwitch()

    expect(abortArkadeSessionForNetworkSwitch).toHaveBeenCalled()
    expect(abortBarkSessionForNetworkSwitch).toHaveBeenCalled()
    expect(awaitLightningLoadQuiescence).not.toHaveBeenCalled()
    expect(awaitLightningSyncQuiescence).not.toHaveBeenCalled()
    expect(awaitLightningSaveQuiescence).not.toHaveBeenCalled()
  })
})
