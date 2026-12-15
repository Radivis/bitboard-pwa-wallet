import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from 'sonner'
import {
  stopBarkEmergencyExitAutomation,
  syncBarkEmergencyExitAutomation,
} from '@/lib/bark/bark-emergency-exit-automation'
import { replaceBarkLoadLifecycleSnapshotForTests, resetBarkLoadLifecycleStateForTests } from '@/lib/wallet/lifecycle/bark-load-lifecycle-orchestrator'
import { useBarkEmergencyExitAutomationStore } from '@/stores/barkEmergencyExitAutomationStore'
import { useFeatureStore } from '@/stores/featureStore'
import { useWalletStore } from '@/stores/walletStore'

const readProceedAutomatically = vi.hoisted(() => vi.fn())
const listEmergencyExits = vi.hoisted(() => vi.fn())
const workerIsAlive = vi.hoisted(() => ({ current: true }))
const getBarkWorker = vi.hoisted(() => vi.fn())

vi.mock('sonner', () => ({
  toast: { error: vi.fn() },
}))

vi.mock('@/workers/bark-factory', () => ({
  getBarkWorker: () => getBarkWorker(),
  getBarkWorkerIfExists: () =>
    workerIsAlive.current
      ? {
          readProceedAutomatically,
          listEmergencyExits,
        }
      : null,
}))

describe('Bark emergency exit automation errors', () => {
  beforeEach(() => {
    getBarkWorker.mockImplementation(() => ({
      readProceedAutomatically,
      listEmergencyExits,
    }))
  })

  afterEach(() => {
    workerIsAlive.current = true
    getBarkWorker.mockReset()
    listEmergencyExits.mockReset()
    stopBarkEmergencyExitAutomation()
    resetBarkLoadLifecycleStateForTests()
    useFeatureStore.setState({ isBarkEnabled: false })
    useWalletStore.setState({
      walletStatus: 'none',
      activeWalletId: null,
      networkMode: 'regtest',
      loadedDescriptorWallet: null,
    })
    vi.mocked(toast.error).mockReset()
  })

  it('keeps the full progress error and leaves the error toast until it is dismissed', async () => {
    const childRejectReason = 'version=3 child would have too many ancestors'
    useFeatureStore.setState({ isBarkEnabled: true })
    useWalletStore.setState({
      walletStatus: 'unlocked',
      activeWalletId: 1,
      networkMode: 'signet',
      loadedDescriptorWallet: null,
    })
    replaceBarkLoadLifecycleSnapshotForTests({
      loadPhase: 'loaded',
      networkMode: 'signet',
      errorMessage: null,
      receiveKeyIndex: null,
    })
    readProceedAutomatically.mockRejectedValue(
      new Error(`${'p'.repeat(400)} https://explorer.example/tx/abc ${childRejectReason}`),
    )

    await syncBarkEmergencyExitAutomation({ walletId: 1, networkMode: 'signet' })

    const shown = useBarkEmergencyExitAutomationStore.getState().errorMessage
    expect(shown).toContain(childRejectReason)
    expect(shown).toContain('[url]')
    expect(shown).not.toContain('https://')
    expect(toast.error).toHaveBeenCalledWith(shown, { duration: Number.POSITIVE_INFINITY })
  })

  it('does not start a Bark worker when the session is already gone', async () => {
    workerIsAlive.current = false
    getBarkWorker.mockImplementation(() => {
      throw new Error('getBarkWorker starts a session')
    })
    useFeatureStore.setState({ isBarkEnabled: true })
    useWalletStore.setState({
      walletStatus: 'unlocked',
      activeWalletId: 1,
      networkMode: 'signet',
      loadedDescriptorWallet: null,
    })
    replaceBarkLoadLifecycleSnapshotForTests({
      loadPhase: 'loaded',
      networkMode: 'signet',
      errorMessage: null,
      receiveKeyIndex: null,
    })

    await syncBarkEmergencyExitAutomation({ walletId: 1, networkMode: 'signet' })

    expect(getBarkWorker).not.toHaveBeenCalled()
    expect(toast.error).not.toHaveBeenCalled()
    expect(useBarkEmergencyExitAutomationStore.getState().errorMessage).toBeNull()
  })

  it('stops the tip loop without starting a worker when the session closes before the exit list', async () => {
    getBarkWorker.mockImplementation(() => {
      throw new Error('getBarkWorker starts a session')
    })
    let proceedReads = 0
    readProceedAutomatically.mockImplementation(async () => {
      proceedReads += 1
      if (proceedReads >= 2) workerIsAlive.current = false
      return true
    })
    useFeatureStore.setState({ isBarkEnabled: true })
    useWalletStore.setState({
      walletStatus: 'unlocked',
      activeWalletId: 1,
      networkMode: 'signet',
      loadedDescriptorWallet: null,
    })
    replaceBarkLoadLifecycleSnapshotForTests({
      loadPhase: 'loaded',
      networkMode: 'signet',
      errorMessage: null,
      receiveKeyIndex: null,
    })

    await syncBarkEmergencyExitAutomation({ walletId: 1, networkMode: 'signet' })

    expect(getBarkWorker).not.toHaveBeenCalled()
    expect(listEmergencyExits).not.toHaveBeenCalled()
    expect(toast.error).not.toHaveBeenCalled()
  })
})
