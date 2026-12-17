import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AddressType, type NetworkMode } from '@/stores/walletStore'
import { enqueueNetworkSwitch, resetNetworkSwitchQueueForTests } from '@/lib/settings/network-switch-abort'

const switchDescriptorWalletNow = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))
const setAddressType = vi.hoisted(() => vi.fn())

const walletState = {
  walletStatus: 'unlocked' as 'unlocked' | 'locked',
  networkMode: 'signet' as NetworkMode,
  addressType: AddressType.Taproot,
  accountId: 0,
  loadedDescriptorWallet: null as { addressType: AddressType } | null,
  setAddressType,
}

vi.mock('@/lib/wallet/settings-switch-wallet', () => ({
  switchDescriptorWalletNow: (...args: unknown[]) => switchDescriptorWalletNow(...args),
}))

vi.mock('@/stores/walletStore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/stores/walletStore')>()
  return {
    ...actual,
    useWalletStore: {
      getState: () => walletState,
    },
    getCommittedAddressType: () =>
      walletState.loadedDescriptorWallet?.addressType ?? walletState.addressType,
  }
})

import { executeSettingsAddressTypeSwitch } from '@/lib/settings/execute-settings-address-type-switch'

describe('executeSettingsAddressTypeSwitch', () => {
  beforeEach(() => {
    resetNetworkSwitchQueueForTests()
    vi.clearAllMocks()
    walletState.walletStatus = 'unlocked'
    walletState.networkMode = 'signet'
    walletState.addressType = AddressType.Taproot
    walletState.accountId = 0
    walletState.loadedDescriptorWallet = null
    switchDescriptorWalletNow.mockResolvedValue(undefined)
  })

  it('waits for a network switch and then uses the network that switch committed', async () => {
    let releaseNetworkSwitch = () => {}
    const networkSwitchGate = new Promise<void>((resolve) => {
      releaseNetworkSwitch = resolve
    })
    const networkSwitch = enqueueNetworkSwitch(async () => {
      await networkSwitchGate
      walletState.networkMode = 'testnet'
    })

    const addressTypeSwitch = executeSettingsAddressTypeSwitch({
      targetAddressType: AddressType.SegWit,
    })

    await Promise.resolve()
    expect(switchDescriptorWalletNow).not.toHaveBeenCalled()

    releaseNetworkSwitch()
    await networkSwitch
    await addressTypeSwitch

    expect(switchDescriptorWalletNow).toHaveBeenCalledWith(
      expect.objectContaining({
        targetNetworkMode: 'testnet',
        currentNetworkMode: 'testnet',
        currentAddressType: AddressType.Taproot,
        targetAddressType: AddressType.SegWit,
        targetAccountId: 0,
        currentAccountId: 0,
        phaseContext: 'addressType',
      }),
    )
  })

  it('does not load a wallet when the queued turn is already on the target address type', async () => {
    const networkSwitch = enqueueNetworkSwitch(async () => {
      walletState.addressType = AddressType.SegWit
    })

    const addressTypeSwitch = executeSettingsAddressTypeSwitch({
      targetAddressType: AddressType.SegWit,
    })

    await networkSwitch
    await addressTypeSwitch

    expect(switchDescriptorWalletNow).not.toHaveBeenCalled()
    expect(setAddressType).not.toHaveBeenCalled()
  })
})
