import { beforeEach, describe, expect, it, vi } from 'vitest'
import { reportIntroductionCompletionReadCanary } from '@/db/introduction-completion-read-canary'
import { WALLET_SQLITE_OPFS_BASENAME } from '@/db/opfs/opfs-sqlite-database-names'
import { useSecureStorageAvailabilityStore } from '@/stores/secureStorageAvailabilityStore'

const opfsRootFileExists = vi.hoisted(() => vi.fn<(fileName: string) => Promise<boolean>>())
const assessOpfsLikelyUnsupported = vi.hoisted(() => vi.fn<() => Promise<boolean>>())

vi.mock('@/db/opfs/opfs-root-file', () => ({
  opfsRootFileExists: (fileName: string) => opfsRootFileExists(fileName),
}))

vi.mock('@/db/opfs/opfs-capability', () => ({
  assessOpfsLikelyUnsupported: () => assessOpfsLikelyUnsupported(),
}))

const failedRead = {
  isPending: false,
  isError: true,
  error: new Error('sqlite failure'),
}

function resetStorage(): void {
  useSecureStorageAvailabilityStore.setState({
    isAvailable: true,
    lastErrorMessage: null,
    opfsLikelyUnsupported: false,
    walletDatabaseUnreadable: false,
  })
  reportIntroductionCompletionReadCanary({
    isPending: false,
    isError: false,
    error: null,
  })
}

describe('introduction completion read canary', () => {
  beforeEach(() => {
    opfsRootFileExists.mockReset()
    assessOpfsLikelyUnsupported.mockReset()
    resetStorage()
  })

  it('reports an unreadable wallet database when the OPFS file exists', async () => {
    opfsRootFileExists.mockResolvedValue(true)

    reportIntroductionCompletionReadCanary(failedRead)

    await vi.waitFor(() => {
      expect(useSecureStorageAvailabilityStore.getState().walletDatabaseUnreadable).toBe(true)
    })
    expect(opfsRootFileExists).toHaveBeenCalledWith(WALLET_SQLITE_OPFS_BASENAME)
    expect(useSecureStorageAvailabilityStore.getState().lastErrorMessage).toBe('sqlite failure')
    expect(assessOpfsLikelyUnsupported).not.toHaveBeenCalled()
  })

  it('keeps the pre-existing secure-storage failure when the OPFS file is absent', async () => {
    opfsRootFileExists.mockResolvedValue(false)
    assessOpfsLikelyUnsupported.mockResolvedValue(true)
    useSecureStorageAvailabilityStore.getState().markUnavailable({
      lastErrorMessage: 'opfs init failed',
      opfsLikelyUnsupported: true,
    })

    reportIntroductionCompletionReadCanary(failedRead)
    await vi.waitFor(() => {
      expect(opfsRootFileExists).toHaveBeenCalled()
    })
    await opfsRootFileExists.mock.results[0]?.value

    const storageState = useSecureStorageAvailabilityStore.getState()
    expect(storageState.walletDatabaseUnreadable).toBe(false)
    expect(storageState.isAvailable).toBe(false)
    expect(storageState.opfsLikelyUnsupported).toBe(true)
    expect(storageState.lastErrorMessage).toBe('opfs init failed')
    expect(assessOpfsLikelyUnsupported).not.toHaveBeenCalled()
  })

  it('uses the pre-existing secure-storage failure when the file is absent and storage still looked available', async () => {
    opfsRootFileExists.mockResolvedValue(false)
    assessOpfsLikelyUnsupported.mockResolvedValue(false)

    reportIntroductionCompletionReadCanary(failedRead)

    await vi.waitFor(() => {
      expect(useSecureStorageAvailabilityStore.getState().isAvailable).toBe(false)
    })
    const storageState = useSecureStorageAvailabilityStore.getState()
    expect(storageState.walletDatabaseUnreadable).toBe(false)
    expect(storageState.opfsLikelyUnsupported).toBe(false)
    expect(storageState.lastErrorMessage).toBe('sqlite failure')
  })
})
