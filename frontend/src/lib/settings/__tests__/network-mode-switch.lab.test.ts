import { beforeEach, describe, expect, it, vi } from 'vitest'

const switchToLabNetworkNow = vi.hoisted(() => vi.fn())
const wrapUpRailsBeforeNetworkSwitch = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))
const getCommittedNetworkMode = vi.hoisted(() => vi.fn(() => 'testnet' as const))

vi.mock('@/stores/walletStore', () => ({
  useWalletStore: {
    getState: () => ({
      walletStatus: 'unlocked',
      addressType: 'taproot',
      accountId: 0,
      setNetworkMode: vi.fn(),
    }),
  },
  getCommittedNetworkMode,
}))

vi.mock('@/lib/lab/switch-to-lab-network', () => ({
  switchToLabNetworkNow,
}))

vi.mock('@/lib/wallet/lifecycle/wrap-up-rails-for-network-switch', () => ({
  wrapUpRailsBeforeNetworkSwitch,
}))

vi.mock('@/lib/wallet/settings-switch-wallet', () => ({
  switchDescriptorWalletNow: vi.fn(),
}))

vi.mock('@/workers/lab-factory', () => ({
  terminateLabWorker: vi.fn(),
}))

vi.mock('@/lib/arkade/arkade-session-service', () => ({
  refreshArkadeSessionAfterNetworkSwitch: vi.fn(),
  reportArkadeSessionOpenError: vi.fn(),
}))

vi.mock('@/lib/bark/bark-session-service', () => ({
  refreshBarkSessionAfterNetworkSwitch: vi.fn(),
}))

vi.mock('@/stores/dashboardStore', () => ({
  useDashboardStore: {
    getState: () => ({
      beginNetworkSwitchLoading: vi.fn(),
      endNetworkSwitchLoading: vi.fn(),
    }),
  },
}))

import { executeNetworkSwitch } from '@/lib/settings/network-mode-switch'
import { resetNetworkSwitchQueueForTests } from '@/lib/settings/network-switch-abort'

describe('executeNetworkSwitch lab failure', () => {
  beforeEach(() => {
    resetNetworkSwitchQueueForTests()
    vi.clearAllMocks()
    getCommittedNetworkMode.mockReturnValue('testnet')
    wrapUpRailsBeforeNetworkSwitch.mockResolvedValue(undefined)
    switchToLabNetworkNow.mockResolvedValue(true)
  })

  it('rejects when the lab switch fails', async () => {
    switchToLabNetworkNow.mockResolvedValue(false)

    await expect(executeNetworkSwitch({ targetNetwork: 'lab' })).rejects.toThrow(
      'Failed to start lab',
    )
  })

  it('resolves when a newer switch aborts the lab turn', async () => {
    const controller = new AbortController()
    switchToLabNetworkNow.mockImplementation(async () => {
      controller.abort()
      return false
    })

    await expect(
      executeNetworkSwitch({ targetNetwork: 'lab', signal: controller.signal }),
    ).resolves.toBeUndefined()
  })
})
