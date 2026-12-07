import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { useWalletStore } from '@/stores/walletStore'
import {
  arkadeAutonomousModeStatusQueryKey,
  arkadeOperatorInfoViewQueryKey,
  arkadeOperatorTrustStatusQueryKey,
} from '@/lib/arkade/arkade-query-keys'

const acceptPendingOperatorConfig = vi.hoisted(() => vi.fn())
const refreshArkadeStoreFromLoadedWasm = vi.hoisted(() => vi.fn(async () => {}))
const orchestrateArkadeSave = vi.hoisted(() => vi.fn(async () => {}))
const toastError = vi.hoisted(() => vi.fn())

vi.mock('@/workers/arkade-factory', () => ({
  getArkadeWorker: () => ({ acceptPendingOperatorConfig }),
}))

vi.mock('@/lib/wallet/wallet-secrets-session', () => ({
  isWalletSecretsSessionActive: async () => false,
}))

vi.mock('@/lib/wallet/lifecycle/arkade-load-lifecycle-orchestrator', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@/lib/wallet/lifecycle/arkade-load-lifecycle-orchestrator')
  >()),
  awaitArkadeLoadQuiescence: async () => {},
}))

vi.mock('@/lib/arkade/arkade-persistence-store-sync', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/arkade/arkade-persistence-store-sync')>()),
  refreshArkadeStoreFromLoadedWasm,
}))

vi.mock('@/lib/wallet/lifecycle/arkade-save-lifecycle-orchestrator', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@/lib/wallet/lifecycle/arkade-save-lifecycle-orchestrator')
  >()),
  orchestrateArkadeSave,
}))

vi.mock('sonner', () => ({
  toast: { error: toastError, info: vi.fn(), success: vi.fn() },
}))

import { useAcceptOperatorConfigMutation } from '@/hooks/useArkadeQueries'

const WALLET_ID = 7
const ARKADE_ACCOUNT_ID = 'arkade-account-1'
const NETWORK_MODE = 'regtest'
const QUERY_SCOPE = {
  walletId: WALLET_ID,
  networkMode: NETWORK_MODE,
  arkadeAccountId: ARKADE_ACCOUNT_ID,
} as const

function renderAcceptMutation() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  const invalidateQueries = vi.spyOn(queryClient, 'invalidateQueries')
  const rendered = renderHook(() => useAcceptOperatorConfigMutation(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  })
  return { ...rendered, invalidateQueries }
}

function invalidatedQueryKeys(invalidateQueries: ReturnType<typeof vi.spyOn>): unknown[] {
  return invalidateQueries.mock.calls.map(
    ([filters]: [{ queryKey?: unknown } | undefined]) => filters?.queryKey,
  )
}

describe('useAcceptOperatorConfigMutation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useWalletStore.setState({
      networkMode: NETWORK_MODE,
      loadedDescriptorWallet: null,
      activeWalletId: WALLET_ID,
      activeArkadeAccountId: ARKADE_ACCOUNT_ID,
    })
  })

  it('refreshes the store and operator trust queries when accept fails', async () => {
    acceptPendingOperatorConfig.mockRejectedValue(new Error('operator unreachable'))
    const { result, invalidateQueries } = renderAcceptMutation()

    result.current.mutate()

    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(refreshArkadeStoreFromLoadedWasm).toHaveBeenCalledWith(ARKADE_ACCOUNT_ID, WALLET_ID)
    expect(orchestrateArkadeSave).toHaveBeenCalledWith(QUERY_SCOPE)
    await waitFor(() => {
      const invalidatedKeys = invalidatedQueryKeys(invalidateQueries)
      expect(invalidatedKeys).toContainEqual(arkadeOperatorTrustStatusQueryKey(QUERY_SCOPE))
      expect(invalidatedKeys).toContainEqual(arkadeOperatorInfoViewQueryKey(QUERY_SCOPE))
      expect(invalidatedKeys).toContainEqual(arkadeAutonomousModeStatusQueryKey(QUERY_SCOPE))
    })
    expect(toastError).toHaveBeenCalledWith('operator unreachable')
  })
})
