import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useWalletStore } from '@/stores/walletStore'

const discardArkadeSessionForWalletDeletion = vi.hoisted(() => vi.fn())
const closeArkadeSession = vi.hoisted(() => vi.fn())

vi.mock('@/lib/arkade/arkade-session-service', () => ({
  discardArkadeSessionForWalletDeletion,
  closeArkadeSession,
}))

vi.mock('@/db/wallet-secrets-write-tracker', () => ({
  awaitInFlightWalletSecretsWrites: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/lib/lightning/lightning-connections-hydration', () => ({
  removeLightningConnectionsHydrationQueries: vi.fn(),
}))

vi.mock('@/lib/wallet/onchain-dashboard-sync', () => ({
  removeOnchainDashboardQueries: vi.fn(),
}))

vi.mock('@/workers/secrets-channel', () => ({
  resetSecretsChannel: vi.fn(),
}))

const terminateWorker = vi.hoisted(() => vi.fn())

vi.mock('@/stores/cryptoStore', () => ({
  useCryptoStore: {
    getState: () => ({ terminateWorker }),
  },
}))

const terminateLightningWorker = vi.hoisted(() => vi.fn())
const forgetLightningWallet = vi.hoisted(() => vi.fn())
const lightningWorkerIfExists = vi.hoisted(() => ({
  current: null as { forgetLightningWallet: typeof forgetLightningWallet } | null,
}))

vi.mock('@/workers/lightning/factory', () => ({
  terminateLightningWorker,
  getLightningWorkerIfExists: () => lightningWorkerIfExists.current,
}))

import { finalizeWalletDeletion } from '@/lib/wallet/wallet-delete-finalize'
import {
  resetLightningRpcInFlightForTests,
  trackLightningPayment,
} from '@/lib/lightning/lightning-rpc-inflight'

describe('finalizeWalletDeletion', () => {
  beforeEach(() => {
    discardArkadeSessionForWalletDeletion.mockReset()
    discardArkadeSessionForWalletDeletion.mockResolvedValue(undefined)
    closeArkadeSession.mockReset()
    terminateWorker.mockReset()
    terminateLightningWorker.mockReset()
    forgetLightningWallet.mockReset()
    forgetLightningWallet.mockResolvedValue(undefined)
    lightningWorkerIfExists.current = { forgetLightningWallet }
    resetLightningRpcInFlightForTests()
    useWalletStore.getState().resetWallet()
    useWalletStore.getState().setActiveWallet(2)
  })

  it('deleting the active wallet waits for Lightning payments, then terminates the lightning worker', async () => {
    let releasePayment: () => void = () => undefined
    const payment = trackLightningPayment(
      new Promise<void>((resolve) => {
        releasePayment = resolve
      }),
    )

    const finalizing = finalizeWalletDeletion({
      deletedWalletId: 2,
      wasActiveWallet: true,
      nextActiveWalletId: 1,
    })
    await vi.waitFor(() => expect(terminateWorker).toHaveBeenCalledTimes(1))
    expect(terminateLightningWorker).not.toHaveBeenCalled()

    releasePayment()
    await payment
    await finalizing

    expect(terminateLightningWorker).toHaveBeenCalledTimes(1)
  })

  it('deleting another wallet forgets it in the lightning worker', async () => {
    await finalizeWalletDeletion({
      deletedWalletId: 3,
      wasActiveWallet: false,
      nextActiveWalletId: 2,
    })

    expect(forgetLightningWallet).toHaveBeenCalledWith(3)
    expect(terminateLightningWorker).not.toHaveBeenCalled()
  })

  it('tears down the crypto worker without discarding Arkade again', async () => {
    await finalizeWalletDeletion({
      deletedWalletId: 2,
      wasActiveWallet: true,
      nextActiveWalletId: 1,
    })

    expect(discardArkadeSessionForWalletDeletion).not.toHaveBeenCalled()
    expect(closeArkadeSession).not.toHaveBeenCalled()
    expect(useWalletStore.getState().activeWalletId).toBe(1)
    expect(useWalletStore.getState().walletStatus).toBe('locked')
    expect(terminateWorker).toHaveBeenCalledTimes(1)
  })
})
