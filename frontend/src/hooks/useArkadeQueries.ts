import { awaitInFlightWalletSecretsWrites } from '@/db/wallet-secrets-write-tracker'
import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { proxy } from 'comlink'
import { toast } from 'sonner'
import { getArkadeWorker } from '@/workers/arkade-factory'
import {
  arkadeBalanceQueryKey,
  arkadeBoardingAddressQueryKey,
  arkadeBoardingStatusQueryKey,
  arkadeBumperAddressQueryKey,
  arkadeBumperInfoQueryKey,
  arkadeOffboardFeeQueryKey,
  arkadeDisabledQueryKey,
  ARKADE_QUERY_DISABLED,
  arkadeAddressQueryKey,
  arkadeReceiveGapQueryKey,
  arkadeAutonomousModeStatusQueryKey,
  arkadeDelegateInfoQueryKey,
  arkadeExitCandidatesQueryKey,
  arkadeHistoryQueryKey,
  arkadeOperatorConfigDiffQueryKey,
  arkadeOperatorInfoViewQueryKey,
  arkadeOperatorScheduledSessionQueryKey,
  arkadeOperatorTrustStatusQueryKey,
  arkadeRecoverableVtxoFeeQueryKey,
  arkadeSignerMigrationPartialResultQueryKey,
  arkadeUnilateralExitCompletionFeeQueryKey,
  arkadeUnilateralExitTimelockQueryKey,
  arkadeUnilateralExitsInProgressQueryKey,
  arkadeUnilateralExitTopologyQueryKey,
  arkadeUnilateralExitBatchEstimateQueryKey,
  arkadeUnilateralExitProgressQueryKey,
  arkadeVtxoExpiryQueryKey,
  arkadeVtxoListQueryKey,
} from '@/lib/arkade/arkade-query-keys'
import type {
  ArkadeBalanceInfo,
  ArkadeOffchainReceiveGap,
  ArkadeBatchJoinResult,
  ArkadeBoardingStatus,
  ArkadeOffboardFeeEstimateParams,
  ArkadePendingBatchIntent,
  ArkadeSignerMigrationResult,
  ArkadeVtxoOutpoint,
} from '@/workers/arkade-api'
import { sortArkadeVtxoOutpoints } from '@/workers/arkade-api'
import { isArkadeActiveForNetworkMode } from '@/lib/arkade/arkade-utils'
import {
  arkadeLoadedSessionMatchesWallet,
  awaitArkadeLoadQuiescence,
  getArkadeLoadLifecycleSnapshot,
  isArkadeLoadFailedForNetwork,
} from '@/lib/wallet/lifecycle/arkade-load-lifecycle-orchestrator'
import { useIsArkadeSessionReady } from '@/hooks/useArkadeLifecycleSnapshots'
import {
  openArkadeSessionForWallet,
} from '@/lib/arkade/arkade-session-service'
import {
  orchestrateArkadeSyncThenSave,
  scheduleBackgroundArkadeOperatorSync,
} from '@/lib/wallet/lifecycle/arkade-sync-lifecycle-orchestrator'
import { orchestrateArkadeSave } from '@/lib/wallet/lifecycle/arkade-save-lifecycle-orchestrator'
import { refreshArkadeStoreFromLoadedWasm } from '@/lib/arkade/arkade-persistence-store-sync'
import { readArkadeDashboardStateFromStore } from '@/lib/arkade/arkade-persistence-store-sync'
import {
  abandonInFlightRegisteredIntents,
  arkadeRefetchIntervalWithPendingBatchIntent,
  boardingStatusHasNoDetectedUtxos,
  boardingStatusRefetchIntervalMs,
  hasPendingBatchIntent,
  hasPendingKind,
  pendingBatchIntentKey,
  isBatchJoinCompleted,
  isBatchJoinWaiting,
  markPendingBatchIntentCancelled,
  pendingOverlapsOnchain,
  pendingBatchIntentFromSources,
  pendingBatchIntentSucceededMessage,
  rememberInFlightRegisteredIntent,
  settleInFlightRegisteredIntents,
} from '@/lib/arkade/arkade-pending-batch-intent'
import {
  ARKADE_BUMPER_FUNDING_POLL_MS,
  ARKADE_EXIT_CANDIDATES_POLL_MS,
  ARKADE_FEE_ESTIMATE_STALE_MS,
  ARKADE_SESSION_POLL_STALE_MS,
  ARKADE_SLOW_METADATA_STALE_MS,
  unilateralExitInProgressRefreshOptions,
  unilateralExitProgressIdlePollMs,
  unilateralExitProgressPollMs,
  UNILATERAL_EXIT_PROGRESS_IDLE_POLL_MS,
  UNILATERAL_EXIT_PROGRESS_POLL_MS,
} from '@/lib/arkade/arkade-query-timings'
import { usePeriodicSyncRefetchInterval } from '@/lib/wallet/periodic-sync/usePeriodicSyncRefetchInterval'
import {
  applyOptimisticExitBalanceDeduction,
  reconcileBalanceAfterExitOperation,
  revertOptimisticExitBalanceDeduction,
  type ExitBalanceOptimisticContext,
} from '@/lib/arkade/arkade-exit-balance-optimistic'
import {
  completeUnilateralExitSuccessToast,
  formatArkadeTxidToastSnippet,
} from '@/lib/arkade/arkade-exit-utils'
import { arkadeOffchainSpendableSats } from '@/lib/arkade/arkade-balance-display'
import {
  isArkadeDelegatorConfigured,
  isArkadeSupportedNetworkMode,
  type ArkadeSupportedNetworkMode,
} from '@/lib/arkade/arkade-endpoints'
import type { ArkadeWalletKey } from '@/lib/arkade/arkade-session-scope'
import {
  getCommittedNetworkMode,
  selectCommittedNetworkMode,
  useWalletStore,
} from '@/stores/walletStore'
import type { NetworkMode } from '@/stores/walletStore'
import { arkadeDashboardWalletDataQueryOptions } from '@/lib/arkade/arkade-dashboard-query-options'
import {
  beginOptimisticBoardingSettle,
  reconcileBalanceAfterBoardingSettle,
  reconcileBoardingStatusAfterSettle,
  revertOptimisticBoardingSettle,
} from '@/lib/arkade/arkade-boarding-settle-optimistic'
import { errorMessage } from '@/lib/shared/utils'
import { isWalletSecretsSessionActive } from '@/lib/wallet/wallet-secrets-session'
import {
  isOperatorTrustPendingDigestChangedError,
  operatorTrustPendingDigestChangedMessage,
} from '@/lib/arkade/arkade-operator-trust-utils'
import {
  assertArkadeSessionUnlocked,
} from '@/lib/arkade/proceed-unilateral-exit-step'
import { persistBumperSidecarAfterWalletWideSyncIfNeeded } from '@/lib/wallet/persist-bumper-sidecar-after-sync'
import { isUnilateralExitBranchComplete } from '@/lib/arkade/unilateral-exit-branch-complete'
import {
  isUnilateralExitProgressWaitingForConfirmation,
  unilateralExitProgressQueryRefetchInterval,
  unilateralExitProgressQueryShouldFetch,
} from '@/lib/arkade/unilateral-exit-progress-query'

function useArkadeQueryBase() {
  const networkMode = useWalletStore(selectCommittedNetworkMode)
  const activeWalletId = useWalletStore((walletState) => walletState.activeWalletId)
  const activeArkadeAccountId = useWalletStore(
    (walletState) => walletState.activeArkadeAccountId,
  )
  const arkadeSessionReady = useIsArkadeSessionReady()
  const sessionReady =
    activeWalletId != null &&
    isArkadeActiveForNetworkMode(networkMode) &&
    isArkadeSupportedNetworkMode(networkMode) &&
    arkadeSessionReady &&
    arkadeLoadedSessionMatchesWallet(activeWalletId)

  return { networkMode, activeWalletId, activeArkadeAccountId, sessionReady }
}

function useArkadeDashboardPeriodicQueryOptions() {
  const refetchInterval = usePeriodicSyncRefetchInterval('arkade')
  return {
    ...arkadeDashboardWalletDataQueryOptions,
    refetchInterval,
  }
}

function useArkadeDelegateQueryBase() {
  const { networkMode, activeWalletId, sessionReady: arkadeSessionReady } =
    useArkadeQueryBase()
  const sessionReady =
    arkadeSessionReady &&
    isArkadeSupportedNetworkMode(networkMode) &&
    isArkadeDelegatorConfigured(networkMode)

  return { networkMode, activeWalletId, sessionReady }
}

async function ensureArkadeSessionOpenForActiveWallet(): Promise<void> {
  const activeWalletId = useWalletStore.getState().activeWalletId
  const networkMode = getCommittedNetworkMode()
  if (
    activeWalletId == null ||
    !isArkadeActiveForNetworkMode(networkMode) ||
    !isArkadeSupportedNetworkMode(networkMode)
  ) {
    await awaitArkadeLoadQuiescence()
    return
  }
  if (!(await isWalletSecretsSessionActive())) {
    await awaitArkadeLoadQuiescence()
    return
  }
  if (
    getArkadeLoadLifecycleSnapshot().loadPhase === 'loaded' &&
    arkadeLoadedSessionMatchesWallet(activeWalletId)
  ) {
    return
  }
  if (isArkadeLoadFailedForNetwork(networkMode)) {
    return
  }
  try {
    await openArkadeSessionForWallet({
      walletId: activeWalletId,
      networkMode,
    })
  } catch {
    // load-error snapshot + retry banner handle UX; queries stay disabled until retry.
  }
}

async function withReadyArkadeWorker<T>(run: () => Promise<T>): Promise<T> {
  await ensureArkadeSessionOpenForActiveWallet()
  return run()
}

async function withReadyArkadeWorkerAndOptionalDelegate<T>(
  networkMode: NetworkMode,
  run: () => Promise<T>,
): Promise<T> {
  await awaitArkadeLoadQuiescence()
  const result = await run()
  if (isArkadeSupportedNetworkMode(networkMode) && isArkadeDelegatorConfigured(networkMode)) {
    await getArkadeWorker().delegateSpendableVtxos()
  }
  return result
}

function walletScopedQueryKey(
  activeWalletId: number | null,
  networkMode: NetworkMode,
  arkadeAccountId: string | null,
  buildKey: (walletKey: ArkadeWalletKey) => readonly unknown[],
  disabledScope: string,
): readonly unknown[] {
  if (activeWalletId != null && isArkadeSupportedNetworkMode(networkMode)) {
    return buildKey({
      walletId: activeWalletId,
      networkMode,
      arkadeAccountId: arkadeAccountId ?? `pending-${networkMode}`,
    })
  }
  return arkadeDisabledQueryKey(disabledScope)
}

async function invalidateArkadeWalletDataQueries(
  queryClient: ReturnType<typeof useQueryClient>,
  walletId: number,
  networkMode: NetworkMode,
  arkadeAccountId: string,
  options?: { skipBalance?: boolean; skipBoardingStatus?: boolean },
): Promise<void> {
  if (!isArkadeSupportedNetworkMode(networkMode)) return

  const invalidations = [
    queryClient.invalidateQueries({
      queryKey: arkadeHistoryQueryKey({ walletId, networkMode, arkadeAccountId }),
    }),
    queryClient.invalidateQueries({
      queryKey: arkadeExitCandidatesQueryKey({ walletId, networkMode, arkadeAccountId }),
    }),
    queryClient.invalidateQueries({
      queryKey: arkadeUnilateralExitsInProgressQueryKey({ walletId, networkMode, arkadeAccountId }),
    }),
    queryClient.invalidateQueries({
      queryKey: arkadeBumperInfoQueryKey({ walletId, networkMode, arkadeAccountId }),
    }),
    queryClient.invalidateQueries({
      queryKey: arkadeVtxoExpiryQueryKey({ walletId, networkMode, arkadeAccountId }),
    }),
    queryClient.invalidateQueries({
      queryKey: arkadeOperatorScheduledSessionQueryKey({ walletId, networkMode, arkadeAccountId }),
    }),
    queryClient.invalidateQueries({
      queryKey: arkadeVtxoListQueryKey({ walletId, networkMode, arkadeAccountId }),
    }),
    queryClient.invalidateQueries({
      queryKey: arkadeRecoverableVtxoFeeQueryKey({ walletId, networkMode, arkadeAccountId }),
    }),
    queryClient.invalidateQueries({
      queryKey: arkadeReceiveGapQueryKey({ walletId, networkMode, arkadeAccountId }),
    }),
  ]

  if (!options?.skipBalance) {
    invalidations.unshift(
      queryClient.invalidateQueries({
        queryKey: arkadeBalanceQueryKey({ walletId, networkMode, arkadeAccountId }),
      }),
    )
  }

  if (!options?.skipBoardingStatus) {
    invalidations.push(
      queryClient.invalidateQueries({
        queryKey: arkadeBoardingStatusQueryKey({ walletId, networkMode, arkadeAccountId }),
      }),
    )
  }

  await Promise.all(invalidations)
}

export function useArkadeBalanceQuery() {
  const { networkMode, activeWalletId, activeArkadeAccountId, sessionReady } =
    useArkadeQueryBase()
  const storeBalance = useWalletStore((walletState) => walletState.arkadeBalance)
  const arkadeDashboardPeriodicQueryOptions = useArkadeDashboardPeriodicQueryOptions()

  return useQuery({
    queryKey: walletScopedQueryKey(
      activeWalletId,
      networkMode,
      activeArkadeAccountId,
      arkadeBalanceQueryKey,
      'balance',
    ),
    enabled: sessionReady,
    initialData: storeBalance ?? undefined,
    queryFn: async () => {
      await ensureArkadeSessionOpenForActiveWallet()
      scheduleBackgroundArkadeOperatorSync()
      return getArkadeWorker().getBalance()
    },
    ...arkadeDashboardPeriodicQueryOptions,
    refetchInterval: (query) =>
      arkadeRefetchIntervalWithPendingBatchIntent(
        hasPendingBatchIntent(query.state.data?.pendingBatchIntents ?? []),
        arkadeDashboardPeriodicQueryOptions.refetchInterval,
      ),
  })
}

export function useArkadeHistoryQuery() {
  const { networkMode, activeWalletId, activeArkadeAccountId, sessionReady } =
    useArkadeQueryBase()
  const storePayments = useWalletStore((walletState) => walletState.arkadePayments)
  const arkadeDashboardPeriodicQueryOptions = useArkadeDashboardPeriodicQueryOptions()

  return useQuery({
    queryKey: walletScopedQueryKey(
      activeWalletId,
      networkMode,
      activeArkadeAccountId,
      arkadeHistoryQueryKey,
      'history',
    ),
    enabled: sessionReady,
    initialData: storePayments.length > 0 ? storePayments : undefined,
    queryFn: async () => {
      await ensureArkadeSessionOpenForActiveWallet()
      scheduleBackgroundArkadeOperatorSync()
      return getArkadeWorker().getTransactionHistory()
    },
    ...arkadeDashboardPeriodicQueryOptions,
  })
}

export async function readArkadeOffchainReceiveGap(): Promise<ArkadeOffchainReceiveGap> {
  return withReadyArkadeWorker(() => getArkadeWorker().getOffchainReceiveGap())
}

export function useArkadeOffchainReceiveGapQuery(receiveAddress: string) {
  const { networkMode, activeWalletId, activeArkadeAccountId, sessionReady } =
    useArkadeQueryBase()

  return useQuery({
    queryKey: [
      ...walletScopedQueryKey(
        activeWalletId,
        networkMode,
        activeArkadeAccountId,
        arkadeReceiveGapQueryKey,
        'receive-gap',
      ),
      receiveAddress,
    ],
    enabled: sessionReady && receiveAddress.length > 0,
    queryFn: () => readArkadeOffchainReceiveGap(),
  })
}

export function useArkadeAddressQuery() {
  const { networkMode, activeWalletId, activeArkadeAccountId, sessionReady } =
    useArkadeQueryBase()
  const storeReceiveAddress = useWalletStore((walletState) => walletState.arkadeReceiveAddress)

  return useQuery({
    queryKey: walletScopedQueryKey(
      activeWalletId,
      networkMode,
      activeArkadeAccountId,
      arkadeAddressQueryKey,
      'address',
    ),
    enabled: sessionReady && activeArkadeAccountId != null,
    initialData: storeReceiveAddress ?? undefined,
    queryFn: () => withReadyArkadeWorker(() => getArkadeWorker().getAddress()),
    staleTime: Number.POSITIVE_INFINITY,
  })
}

export function useArkadeNewAddressMutation() {
  const queryClient = useQueryClient()
  const { networkMode, activeWalletId, activeArkadeAccountId } =
    useArkadeQueryBase()

  return useMutation({
    mutationFn: async () => {
      assertArkadeSessionUnlocked(activeWalletId)
      const newAddress = await withReadyArkadeWorker(() => getArkadeWorker().getNewAddress())
      await awaitInFlightWalletSecretsWrites()
      return newAddress
    },
    onSuccess: async () => {
      toast.success('New Arkade address generated')
      if (activeWalletId == null || !isArkadeSupportedNetworkMode(networkMode)) {
        return
      }
      const displayAddress = await withReadyArkadeWorker(() =>
        getArkadeWorker().getAddress(),
      )
      const addressQueryKey = walletScopedQueryKey(
        activeWalletId,
        networkMode,
        activeArkadeAccountId,
        arkadeAddressQueryKey,
        'address',
      )
      if (!addressQueryKey.includes(ARKADE_QUERY_DISABLED)) {
        queryClient.setQueryData(addressQueryKey, displayAddress)
      }
      const dashboardState = readArkadeDashboardStateFromStore()
      if (dashboardState.balance != null) {
        useWalletStore.getState().setArkadeDashboardState({
          balance: dashboardState.balance,
          payments: dashboardState.payments,
          receiveAddress: displayAddress,
        })
      } else {
        useWalletStore.setState({ arkadeReceiveAddress: displayAddress })
      }
    },
    onError: (err) => {
      toast.error(errorMessage(err))
    },
  })
}

export function useArkadeBoardingAddressQuery() {
  const { networkMode, activeWalletId, activeArkadeAccountId, sessionReady } =
    useArkadeQueryBase()

  return useQuery({
    queryKey: walletScopedQueryKey(
      activeWalletId,
      networkMode,
      activeArkadeAccountId,
      arkadeBoardingAddressQueryKey,
      'boarding-address',
    ),
    enabled: sessionReady,
    queryFn: () => withReadyArkadeWorker(() => getArkadeWorker().getBoardingAddress()),
    staleTime: ARKADE_SLOW_METADATA_STALE_MS,
  })
}

export function useArkadeBoardingStatusQuery(options?: { pollWhileEmpty?: boolean }) {
  const { networkMode, activeWalletId, activeArkadeAccountId, sessionReady } =
    useArkadeQueryBase()
  const pollWhileEmpty = options?.pollWhileEmpty === true

  return useQuery({
    queryKey: walletScopedQueryKey(
      activeWalletId,
      networkMode,
      activeArkadeAccountId,
      arkadeBoardingStatusQueryKey,
      'boarding-status',
    ),
    enabled: sessionReady,
    queryFn: () => withReadyArkadeWorker(() => getArkadeWorker().getBoardingStatus()),
    refetchInterval: (query) =>
      boardingStatusRefetchIntervalMs({
        hasPendingIntent: hasPendingBatchIntent(query.state.data?.pendingBatchIntents ?? []),
        pollWhileEmpty,
        hasNoDetectedUtxos: boardingStatusHasNoDetectedUtxos(query.state.data),
      }),
    staleTime: ARKADE_SESSION_POLL_STALE_MS,
  })
}

export function usePendingBatchIntents(): ArkadePendingBatchIntent[] {
  const boardingStatusQuery = useArkadeBoardingStatusQuery()
  const balanceQuery = useArkadeBalanceQuery()
  return pendingBatchIntentFromSources(
    boardingStatusQuery.data?.pendingBatchIntents,
    balanceQuery.data?.pendingBatchIntents,
  )
}

export function useHasPendingBatchIntent(): boolean {
  return hasPendingBatchIntent(usePendingBatchIntents())
}

export function useHasPendingOnchainBatchIntent(): boolean {
  return pendingOverlapsOnchain(usePendingBatchIntents())
}

export function useHasPendingBatchIntentKind(kind: string): boolean {
  return hasPendingKind(usePendingBatchIntents(), kind)
}

export function pendingBatchIntentActionParams(intent: ArkadePendingBatchIntent): {
  onchainOutpoints: ArkadeVtxoOutpoint[]
  vtxoOutpoints: ArkadeVtxoOutpoint[]
} {
  return {
    onchainOutpoints: intent.onchainOutpoints,
    vtxoOutpoints: intent.vtxoOutpoints,
  }
}

export function pendingBatchIntentStableKey(intent: ArkadePendingBatchIntent): string {
  return pendingBatchIntentKey(intent)
}

export function useArkadeDelegateInfoQuery() {
  const { networkMode, sessionReady } = useArkadeDelegateQueryBase()

  return useQuery({
    queryKey: isArkadeSupportedNetworkMode(networkMode)
      ? arkadeDelegateInfoQueryKey(networkMode)
      : arkadeDisabledQueryKey('delegator'),
    enabled: sessionReady,
    queryFn: () => withReadyArkadeWorker(() => getArkadeWorker().getDelegateInfo()),
    staleTime: ARKADE_SLOW_METADATA_STALE_MS,
  })
}

export function useArkadeVtxoExpiryQuery() {
  const { networkMode, activeWalletId, activeArkadeAccountId, sessionReady } =
    useArkadeQueryBase()
  const arkadeDashboardPeriodicQueryOptions = useArkadeDashboardPeriodicQueryOptions()

  return useQuery({
    queryKey: walletScopedQueryKey(
      activeWalletId,
      networkMode,
      activeArkadeAccountId,
      arkadeVtxoExpiryQueryKey,
      'vtxo-expiry',
    ),
    enabled: sessionReady,
    queryFn: async () => {
      await ensureArkadeSessionOpenForActiveWallet()
      scheduleBackgroundArkadeOperatorSync()
      return getArkadeWorker().getVtxoExpiryStatus()
    },
    ...arkadeDashboardPeriodicQueryOptions,
  })
}

export function useArkadeOperatorScheduledSessionQuery() {
  const { networkMode, activeWalletId, activeArkadeAccountId, sessionReady } =
    useArkadeQueryBase()
  const arkadeDashboardPeriodicQueryOptions = useArkadeDashboardPeriodicQueryOptions()

  return useQuery({
    queryKey: walletScopedQueryKey(
      activeWalletId,
      networkMode,
      activeArkadeAccountId,
      arkadeOperatorScheduledSessionQueryKey,
      'operator-scheduled-session',
    ),
    enabled: sessionReady,
    queryFn: async () => {
      await ensureArkadeSessionOpenForActiveWallet()
      scheduleBackgroundArkadeOperatorSync()
      return getArkadeWorker().getOperatorScheduledSession()
    },
    ...arkadeDashboardPeriodicQueryOptions,
  })
}

export function useArkadeVtxoListQuery() {
  const { networkMode, activeWalletId, activeArkadeAccountId, sessionReady } =
    useArkadeQueryBase()
  const arkadeDashboardPeriodicQueryOptions = useArkadeDashboardPeriodicQueryOptions()

  return useQuery({
    queryKey: walletScopedQueryKey(
      activeWalletId,
      networkMode,
      activeArkadeAccountId,
      arkadeVtxoListQueryKey,
      'vtxo-list',
    ),
    enabled: sessionReady,
    queryFn: async () => {
      await ensureArkadeSessionOpenForActiveWallet()
      scheduleBackgroundArkadeOperatorSync()
      return getArkadeWorker().listVtxos()
    },
    ...arkadeDashboardPeriodicQueryOptions,
  })
}

export function useArkadeSendMutation() {
  const queryClient = useQueryClient()
  const { networkMode, activeWalletId, activeArkadeAccountId } =
    useArkadeQueryBase()

  return useMutation({
    mutationFn: async (params: { address: string; amountSats: number }) => {
      assertArkadeSessionUnlocked(activeWalletId)
      return withReadyArkadeWorkerAndOptionalDelegate(networkMode, () =>
        getArkadeWorker().sendPayment(params),
      )
    },
    retry: false,
    onSuccess: (txid) => {
      toast.success(`Arkade payment sent (${formatArkadeTxidToastSnippet(txid)})`)
      if (
        activeWalletId != null &&
        activeArkadeAccountId != null &&
        isArkadeSupportedNetworkMode(networkMode)
      ) {
        void invalidateArkadeWalletDataQueries(
          queryClient,
          activeWalletId,
          networkMode,
          activeArkadeAccountId,
        )
      }
    },
    onError: (err) => {
      toast.error(errorMessage(err))
    },
  })
}

function toastBatchJoinResult(
  result: ArkadeBatchJoinResult,
  kindFallback: string,
  idleMessage?: string,
): void {
  if (isBatchJoinWaiting(result)) {
    abandonInFlightRegisteredIntents()
    return
  }
  if (isBatchJoinCompleted(result) && result.commitmentTxid) {
    settleInFlightRegisteredIntents()
    toast.success(
      pendingBatchIntentSucceededMessage(result.pendingIntent?.kind ?? kindFallback),
    )
    return
  }
  abandonInFlightRegisteredIntents()
  if (idleMessage != null) {
    toast.info(idleMessage)
  }
}

function upsertPendingBatchIntent(
  intents: ArkadePendingBatchIntent[] | undefined,
  incoming: ArkadePendingBatchIntent,
): ArkadePendingBatchIntent[] {
  const incomingKey = pendingBatchIntentKey(incoming)
  return [
    ...(intents ?? []).filter((item) => pendingBatchIntentKey(item) !== incomingKey),
    incoming,
  ]
}

function patchPendingBatchIntentQueryCaches(
  queryClient: QueryClient,
  walletId: number,
  networkMode: ArkadeSupportedNetworkMode,
  arkadeAccountId: string,
  intent: ArkadePendingBatchIntent,
): void {
  rememberInFlightRegisteredIntent(intent)
  const boardingStatusKey = arkadeBoardingStatusQueryKey({ walletId, networkMode, arkadeAccountId })
  const balanceKey = arkadeBalanceQueryKey({ walletId, networkMode, arkadeAccountId })
  queryClient.setQueryData<ArkadeBoardingStatus>(boardingStatusKey, (previous) =>
    previous == null
      ? previous
      : {
          ...previous,
          pendingBatchIntents: upsertPendingBatchIntent(
            previous.pendingBatchIntents,
            intent,
          ),
        },
  )
  queryClient.setQueryData<ArkadeBalanceInfo>(balanceKey, (previous) =>
    previous == null
      ? previous
      : {
          ...previous,
          pendingBatchIntents: upsertPendingBatchIntent(
            previous.pendingBatchIntents,
            intent,
          ),
        },
  )
}

function pendingBatchIntentOnRegisteredHandler(
  queryClient: QueryClient,
  walletId: number | null,
  networkMode: NetworkMode,
  arkadeAccountId: string | null,
): (intent: ArkadePendingBatchIntent) => void {
  return (intent) => {
    if (
      walletId == null ||
      arkadeAccountId == null ||
      !isArkadeSupportedNetworkMode(networkMode)
    ) {
      rememberInFlightRegisteredIntent(intent)
      return
    }
    patchPendingBatchIntentQueryCaches(
      queryClient,
      walletId,
      networkMode,
      arkadeAccountId,
      intent,
    )
  }
}

export function useArkadeRenewMutation() {
  const queryClient = useQueryClient()
  const { networkMode, activeWalletId, activeArkadeAccountId } =
    useArkadeQueryBase()

  return useMutation({
    mutationFn: async () => {
      assertArkadeSessionUnlocked(activeWalletId)
      const onRegistered = pendingBatchIntentOnRegisteredHandler(
        queryClient,
        activeWalletId,
        networkMode,
        activeArkadeAccountId,
      )
      return withReadyArkadeWorker(() =>
        getArkadeWorker().renewVtxosNow(proxy(onRegistered)),
      )
    },
    onSuccess: async (result) => {
      toastBatchJoinResult(
        result,
        'renew',
        'No VTXOs are in the renewal window yet',
      )
      if (
        activeWalletId != null &&
        activeArkadeAccountId != null &&
        isArkadeSupportedNetworkMode(networkMode)
      ) {
        await invalidateArkadeWalletDataQueries(
          queryClient,
          activeWalletId,
          networkMode,
          activeArkadeAccountId,
        )
      }
    },
    onError: (err) => {
      toast.error(errorMessage(err))
    },
  })
}

export function useArkadeCancelPendingBatchIntentMutation() {
  const queryClient = useQueryClient()
  const { networkMode, activeWalletId, activeArkadeAccountId } = useArkadeQueryBase()
  return useMutation({
    mutationFn: async (intent: ArkadePendingBatchIntent) => {
      assertArkadeSessionUnlocked(activeWalletId)
      return withReadyArkadeWorker(() =>
        getArkadeWorker().cancelPendingBatchIntent(pendingBatchIntentActionParams(intent)),
      )
    },
    onSuccess: async (_result, intent) => {
      markPendingBatchIntentCancelled(intent)
      if (
        activeWalletId != null &&
        activeArkadeAccountId != null &&
        isArkadeSupportedNetworkMode(networkMode)
      ) {
        await invalidateArkadeWalletDataQueries(
          queryClient,
          activeWalletId,
          networkMode,
          activeArkadeAccountId,
        )
      }
    },
    onError: (err) => toast.error(errorMessage(err)),
  })
}

export function useArkadeRetryPendingBatchIntentMutation() {
  const queryClient = useQueryClient()
  const { networkMode, activeWalletId, activeArkadeAccountId } = useArkadeQueryBase()
  return useMutation({
    mutationFn: async (intent: ArkadePendingBatchIntent) => {
      assertArkadeSessionUnlocked(activeWalletId)
      const onRegistered = pendingBatchIntentOnRegisteredHandler(
        queryClient,
        activeWalletId,
        networkMode,
        activeArkadeAccountId,
      )
      return withReadyArkadeWorker(() =>
        getArkadeWorker().retryPendingBatchIntent(
          pendingBatchIntentActionParams(intent),
          proxy(onRegistered),
        ),
      )
    },
    onSuccess: async (result, intent) => {
      toastBatchJoinResult(result, intent.kind)
      if (
        activeWalletId != null &&
        activeArkadeAccountId != null &&
        isArkadeSupportedNetworkMode(networkMode)
      ) {
        await invalidateArkadeWalletDataQueries(
          queryClient,
          activeWalletId,
          networkMode,
          activeArkadeAccountId,
        )
      }
    },
    onError: (err) => toast.error(errorMessage(err)),
  })
}

export function useArkadeRecoverRecoverableVtxosMutation() {
  const queryClient = useQueryClient()
  const { networkMode, activeWalletId, activeArkadeAccountId } =
    useArkadeQueryBase()

  return useMutation({
    mutationFn: async () => {
      assertArkadeSessionUnlocked(activeWalletId)
      const onRegistered = pendingBatchIntentOnRegisteredHandler(
        queryClient,
        activeWalletId,
        networkMode,
        activeArkadeAccountId,
      )
      return withReadyArkadeWorker(() =>
        getArkadeWorker().recoverRecoverableVtxos(proxy(onRegistered)),
      )
    },
    onSuccess: async (result) => {
      toastBatchJoinResult(
        result,
        'recover',
        'No recoverable VTXOs to settle right now',
      )
      if (
        activeWalletId != null &&
        activeArkadeAccountId != null &&
        isArkadeSupportedNetworkMode(networkMode)
      ) {
        await invalidateArkadeWalletDataQueries(
          queryClient,
          activeWalletId,
          networkMode,
          activeArkadeAccountId,
        )
      }
    },
    onError: (err) => {
      toast.error(errorMessage(err))
    },
  })
}

export function useArkadeSignerMigrationPartialResultQuery() {
  const queryClient = useQueryClient()
  const migrationHint = useWalletStore(
    (walletState) => walletState.arkadeSignerMigrationHint,
  )
  const { networkMode, activeWalletId, activeArkadeAccountId, sessionReady } =
    useArkadeQueryBase()

  const queryKey = walletScopedQueryKey(
    activeWalletId,
    networkMode,
    activeArkadeAccountId,
    (walletKey) =>
      arkadeSignerMigrationPartialResultQueryKey(
        walletKey,
        migrationHint?.previousSignerPkHex ?? '',
      ),
    'signer-migration-partial',
  )

  return useQuery({
    queryKey,
    enabled:
      migrationHint != null &&
      sessionReady &&
      activeWalletId != null &&
      activeArkadeAccountId != null &&
      isArkadeSupportedNetworkMode(networkMode),
    queryFn: async () =>
      queryClient.getQueryData<ArkadeSignerMigrationResult>(queryKey) ?? null,
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 1000 * 60 * 30,
  })
}

export function useArkadeSignerMigrationMutation() {
  const queryClient = useQueryClient()
  const { networkMode, activeWalletId, activeArkadeAccountId } =
    useArkadeQueryBase()

  return useMutation({
    mutationFn: async () => {
      if (activeWalletId == null || activeArkadeAccountId == null) {
        throw new Error('Arkade session is not ready')
      }
      const onRegistered = pendingBatchIntentOnRegisteredHandler(
        queryClient,
        activeWalletId,
        networkMode,
        activeArkadeAccountId,
      )
      const migrationResult = await orchestrateArkadeSyncThenSave({
        walletId: activeWalletId,
        networkMode,
        arkadeAccountId: activeArkadeAccountId,
        syncKind: 'signerMigration',
        awaitCompletion: true,
        throwOnError: true,
        onIntentRegistered: proxy(onRegistered),
      })
      if (migrationResult == null) {
        throw new Error('Signer migration did not return a result')
      }
      return migrationResult
    },
    onSuccess: async (migrationResult) => {
      if (migrationResult.settleTxids.length > 0) {
        settleInFlightRegisteredIntents()
        toast.success(pendingBatchIntentSucceededMessage('migrate'))
      } else {
        abandonInFlightRegisteredIntents()
      }
      if (
        activeWalletId == null ||
        activeArkadeAccountId == null ||
        !isArkadeSupportedNetworkMode(networkMode)
      ) {
        return
      }

      const migrationHint = useWalletStore.getState().arkadeSignerMigrationHint
      const partialResultQueryKey =
        migrationHint != null
          ? arkadeSignerMigrationPartialResultQueryKey({ walletId: activeWalletId, networkMode, arkadeAccountId: activeArkadeAccountId }, 
              migrationHint.previousSignerPkHex,
            )
          : null

      if (migrationResult.migrationComplete) {
        if (partialResultQueryKey != null) {
          queryClient.removeQueries({ queryKey: partialResultQueryKey })
        }
        useWalletStore.getState().setArkadeSignerMigrationHint(null)
      } else if (partialResultQueryKey != null) {
        queryClient.setQueryData(partialResultQueryKey, migrationResult)
      }

      await invalidateArkadeWalletDataQueries(
        queryClient,
        activeWalletId,
        networkMode,
        activeArkadeAccountId,
      )
    },
  })
}

export function useArkadeOnboardMutation() {
  const queryClient = useQueryClient()
  const { networkMode, activeWalletId, activeArkadeAccountId } =
    useArkadeQueryBase()

  return useMutation({
    mutationFn: async () => {
      assertArkadeSessionUnlocked(activeWalletId)
      const onRegistered = pendingBatchIntentOnRegisteredHandler(
        queryClient,
        activeWalletId,
        networkMode,
        activeArkadeAccountId,
      )
      return withReadyArkadeWorkerAndOptionalDelegate(networkMode, () =>
        getArkadeWorker().onboardBoardedUtxos(proxy(onRegistered)),
      )
    },
    onMutate: async () => {
      if (
        activeWalletId == null ||
        activeArkadeAccountId == null ||
        !isArkadeSupportedNetworkMode(networkMode)
      ) {
        return undefined
      }

      const boardingStatusKey = arkadeBoardingStatusQueryKey({ walletId: activeWalletId, networkMode, arkadeAccountId: activeArkadeAccountId })
      const balanceKey = arkadeBalanceQueryKey({ walletId: activeWalletId, networkMode, arkadeAccountId: activeArkadeAccountId })
      await queryClient.cancelQueries({ queryKey: boardingStatusKey })
      await queryClient.cancelQueries({ queryKey: balanceKey })

      return beginOptimisticBoardingSettle(
        queryClient,
        activeWalletId,
        networkMode,
        activeArkadeAccountId,
      )
    },
    onSuccess: async (result, _variables, context) => {
      if (isBatchJoinWaiting(result)) {
        if (context != null) {
          revertOptimisticBoardingSettle(queryClient, context)
        }
      }
      toastBatchJoinResult(result, 'board')
      if (
        activeWalletId == null ||
        activeArkadeAccountId == null ||
        !isArkadeSupportedNetworkMode(networkMode)
      ) {
        return
      }

      if (isBatchJoinWaiting(result)) {
        await invalidateArkadeWalletDataQueries(
          queryClient,
          activeWalletId,
          networkMode,
          activeArkadeAccountId,
        )
        return
      }

      const settledSats = context?.settledSats ?? 0
      const boardingStatusKey = arkadeBoardingStatusQueryKey({ walletId: activeWalletId, networkMode, arkadeAccountId: activeArkadeAccountId })
      const balanceKey = arkadeBalanceQueryKey({ walletId: activeWalletId, networkMode, arkadeAccountId: activeArkadeAccountId })

      await queryClient.refetchQueries({ queryKey: balanceKey })
      const fetchedBalance = queryClient.getQueryData<ArkadeBalanceInfo>(balanceKey)
      if (fetchedBalance != null && settledSats > 0) {
        queryClient.setQueryData(
          balanceKey,
          reconcileBalanceAfterBoardingSettle(fetchedBalance, settledSats),
        )
      }

      await queryClient.refetchQueries({ queryKey: boardingStatusKey })
      const fetchedStatus = queryClient.getQueryData<ArkadeBoardingStatus>(boardingStatusKey)
      if (fetchedStatus != null && settledSats > 0) {
        queryClient.setQueryData(
          boardingStatusKey,
          reconcileBoardingStatusAfterSettle(fetchedStatus, settledSats),
        )
      }

      await invalidateArkadeWalletDataQueries(
        queryClient,
        activeWalletId,
        networkMode,
        activeArkadeAccountId,
        { skipBalance: true, skipBoardingStatus: true },
      )
    },
    onError: (err, _variables, context) => {
      if (context != null) {
        revertOptimisticBoardingSettle(queryClient, context)
      }
      toast.error(errorMessage(err))
    },
  })
}

export function useArkadeExitCandidatesQuery(enabled: boolean) {
  const { networkMode, activeWalletId, activeArkadeAccountId, sessionReady } =
    useArkadeQueryBase()

  return useQuery({
    queryKey: walletScopedQueryKey(
      activeWalletId,
      networkMode,
      activeArkadeAccountId,
      arkadeExitCandidatesQueryKey,
      'exit-candidates',
    ),
    enabled: enabled && sessionReady,
    queryFn: () => withReadyArkadeWorker(() => getArkadeWorker().listExitCandidates()),
    // Keep the candidate list fresh while the dialog is open so swept/expired VTXOs drop out
    // instead of lingering as startable rows.
    refetchInterval: enabled ? ARKADE_EXIT_CANDIDATES_POLL_MS : false,
    staleTime: ARKADE_SESSION_POLL_STALE_MS,
  })
}

/** Operator CSV delay for the complete page. Does not Esplora-scan the bumper wallet. */
export function useArkadeUnilateralExitTimelockQuery(enabled: boolean) {
  const { networkMode, activeWalletId, activeArkadeAccountId, sessionReady } =
    useArkadeQueryBase()

  return useQuery({
    queryKey: walletScopedQueryKey(
      activeWalletId,
      networkMode,
      activeArkadeAccountId,
      arkadeUnilateralExitTimelockQueryKey,
      'unilateral-exit-timelock',
    ),
    enabled: enabled && sessionReady,
    queryFn: () =>
      withReadyArkadeWorker(() => getArkadeWorker().unilateralExitTimelock()),
    staleTime: ARKADE_SESSION_POLL_STALE_MS,
  })
}

/** Next unused bumper address without an Esplora scan. */
export function useArkadeBumperAddressQuery(enabled: boolean) {
  const { networkMode, activeWalletId, activeArkadeAccountId, sessionReady } =
    useArkadeQueryBase()

  return useQuery({
    queryKey: walletScopedQueryKey(
      activeWalletId,
      networkMode,
      activeArkadeAccountId,
      arkadeBumperAddressQueryKey,
      'bumper-address',
    ),
    enabled: enabled && sessionReady,
    queryFn: () =>
      withReadyArkadeWorker(() => getArkadeWorker().peekOnchainBumperAddress()),
    staleTime: ARKADE_SESSION_POLL_STALE_MS,
  })
}

export function useArkadeBumperInfoQuery(
  enabled: boolean,
  pollWhileUnderfunded = false,
) {
  const { networkMode, activeWalletId, activeArkadeAccountId, sessionReady } =
    useArkadeQueryBase()

  return useQuery({
    queryKey: walletScopedQueryKey(
      activeWalletId,
      networkMode,
      activeArkadeAccountId,
      arkadeBumperInfoQueryKey,
      'bumper',
    ),
    enabled: enabled && sessionReady,
    queryFn: async () => {
      const info = await withReadyArkadeWorker(() => getArkadeWorker().getOnchainBumperInfo())
      if (activeWalletId != null) {
        await persistBumperSidecarAfterWalletWideSyncIfNeeded({
          walletId: activeWalletId,
          networkMode,
          needsBumperWalletSync: info.needsBumperWalletSync === true,
        })
      }
      return info
    },
    staleTime: ARKADE_SESSION_POLL_STALE_MS,
    // Poll only while an active exit flow is waiting for a bumper top-up to confirm.
    refetchInterval: pollWhileUnderfunded ? ARKADE_BUMPER_FUNDING_POLL_MS : false,
  })
}

export function useArkadeUnilateralExitsInProgressQuery(
  enabled: boolean,
  options?: { refreshWhileUnfocused?: boolean },
) {
  const { networkMode, activeWalletId, activeArkadeAccountId, sessionReady } =
    useArkadeQueryBase()
  const queryEnabled = enabled && sessionReady
  const refreshOptions = unilateralExitInProgressRefreshOptions(
    queryEnabled,
    options?.refreshWhileUnfocused === true,
  )

  return useQuery({
    queryKey: walletScopedQueryKey(
      activeWalletId,
      networkMode,
      activeArkadeAccountId,
      arkadeUnilateralExitsInProgressQueryKey,
      'unilateral-exits-in-progress',
    ),
    enabled: queryEnabled,
    queryFn: async () => {
      const rows = await withReadyArkadeWorker(() =>
        getArkadeWorker().listUnilateralExitsInProgress(),
      )
      void import('@/lib/wallet/lifecycle/unilateral-exit/unilateral-exit-runtime').then(
        (runtime) => runtime.hydrateVtxoExitChildrenFromWasm(),
      )
      return sortArkadeVtxoOutpoints(rows)
    },
    ...refreshOptions,
    staleTime: 0,
  })
}

export function useArkadeUnilateralExitCompletionFeeQuery(params: {
  enabled: boolean
  vtxoOutpoints: ArkadeVtxoOutpoint[]
  destinationAddress: string
  feeRateSatPerVb: number
  /** Identity of selected rows WASM already marks claimable, so a swap of ready and waiting rows refetches the estimate. */
  readinessRevision?: string
}) {
  const { networkMode, activeWalletId, activeArkadeAccountId, sessionReady } =
    useArkadeQueryBase()
  const destinationTrimmed = params.destinationAddress.trim()
  const sortedVtxoOutpoints = sortArkadeVtxoOutpoints(params.vtxoOutpoints)
  const enabled =
    params.enabled &&
    sessionReady &&
    sortedVtxoOutpoints.length > 0 &&
    destinationTrimmed.length > 0 &&
    Number.isFinite(params.feeRateSatPerVb) &&
    params.feeRateSatPerVb > 0

  return useQuery({
    queryKey:
      activeWalletId != null &&
      activeArkadeAccountId != null &&
      isArkadeSupportedNetworkMode(networkMode)
        ? [
            ...arkadeUnilateralExitCompletionFeeQueryKey({ walletId: activeWalletId, networkMode, arkadeAccountId: activeArkadeAccountId }, 
              sortedVtxoOutpoints,
              destinationTrimmed,
              params.feeRateSatPerVb,
            ),
            params.readinessRevision ?? '',
          ]
        : arkadeDisabledQueryKey('unilateral-completion-fee'),
    enabled,
    queryFn: () =>
      withReadyArkadeWorker(() =>
        getArkadeWorker().estimateUnilateralExitCompletion({
          vtxoOutpoints: sortedVtxoOutpoints,
          destinationAddress: destinationTrimmed,
          feeRateSatPerVb: params.feeRateSatPerVb,
        }),
      ),
    staleTime: ARKADE_FEE_ESTIMATE_STALE_MS,
  })
}

export function useArkadeOffboardMutation() {
  const queryClient = useQueryClient()
  const { networkMode, activeWalletId, activeArkadeAccountId } =
    useArkadeQueryBase()

  return useMutation({
    mutationFn: async (params: {
      destinationAddress: string
      amountSats?: number
    }) => {
      assertArkadeSessionUnlocked(activeWalletId)
      const onRegistered = pendingBatchIntentOnRegisteredHandler(
        queryClient,
        activeWalletId,
        networkMode,
        activeArkadeAccountId,
      )
      return withReadyArkadeWorker(() =>
        getArkadeWorker().offboard(params, proxy(onRegistered)),
      )
    },
    onMutate: async (params) => {
      if (
        activeWalletId == null ||
        activeArkadeAccountId == null ||
        !isArkadeSupportedNetworkMode(networkMode)
      ) {
        return undefined
      }
      const balanceKey = arkadeBalanceQueryKey({ walletId: activeWalletId, networkMode, arkadeAccountId: activeArkadeAccountId })
      const previousBalance = queryClient.getQueryData<ArkadeBalanceInfo>(balanceKey)
      const deductedSats =
        params.amountSats ??
        (previousBalance != null ? arkadeOffchainSpendableSats(previousBalance) : 0)
      // Collaborative: snapshot still lists exiting VTXOs as spendable — deduct optimistically.
      return applyOptimisticExitBalanceDeduction(
        queryClient,
        activeWalletId,
        networkMode,
        activeArkadeAccountId,
        deductedSats,
        'offboardInProgressSats',
      )
    },
    onSuccess: async (result, _params, context) => {
      toastBatchJoinResult(result, 'offboard')
      if (activeWalletId != null && activeArkadeAccountId != null) {
        await invalidateArkadeWalletDataQueries(
          queryClient,
          activeWalletId,
          networkMode,
          activeArkadeAccountId,
        )
        await reconcileExitBalanceAfterMutation(queryClient, context)
      }
    },
    onError: (err, _params, context) => {
      if (context != null) {
        revertOptimisticExitBalanceDeduction(queryClient, context)
      }
      toast.error(errorMessage(err))
    },
  })
}

async function reconcileExitBalanceAfterMutation(
  queryClient: ReturnType<typeof useQueryClient>,
  context: ExitBalanceOptimisticContext | undefined,
): Promise<void> {
  if (context == null) {
    return
  }
  const fetched = await getArkadeWorker().getBalance()
  const reconciled = reconcileBalanceAfterExitOperation(fetched, context)
  queryClient.setQueryData(context.balanceKey, reconciled)
  const walletState = useWalletStore.getState()
  walletState.setArkadeDashboardState({
    balance: reconciled,
    payments: walletState.arkadePayments,
    receiveAddress: walletState.arkadeReceiveAddress ?? '',
  })
}

export function useArkadeCompleteUnilateralExitMutation() {
  const queryClient = useQueryClient()
  const { networkMode, activeWalletId, activeArkadeAccountId } =
    useArkadeQueryBase()

  return useMutation({
    mutationFn: async (params: {
      vtxoOutpoints: ArkadeVtxoOutpoint[]
      destinationAddress: string
      feeRateSatPerVb: number
    }) => {
      assertArkadeSessionUnlocked(activeWalletId)
      const txid = await withReadyArkadeWorker(() =>
        getArkadeWorker().completeUnilateralExit(params),
      )
      return txid
    },
    onSuccess: async (txid) => {
      const successToast = completeUnilateralExitSuccessToast(txid)
      toast.success(successToast.title, successToast.options)
      await import('@/lib/wallet/lifecycle/unilateral-exit/unilateral-exit-runtime').then(
        (runtime) => runtime.hydrateVtxoExitChildrenFromWasm(),
      )
      if (activeWalletId != null && activeArkadeAccountId != null) {
        await invalidateArkadeWalletDataQueries(
          queryClient,
          activeWalletId,
          networkMode,
          activeArkadeAccountId,
        )
      }
    },
    onError: (err) => {
      toast.error(errorMessage(err))
    },
  })
}

export function useArkadeRecoverableVtxoFeeQuery(params: { enabled: boolean }) {
  const { networkMode, activeWalletId, activeArkadeAccountId, sessionReady } =
    useArkadeQueryBase()
  const enabled = params.enabled && sessionReady

  return useQuery({
    queryKey:
      activeWalletId != null &&
      activeArkadeAccountId != null &&
      isArkadeSupportedNetworkMode(networkMode)
        ? arkadeRecoverableVtxoFeeQueryKey({ walletId: activeWalletId, networkMode, arkadeAccountId: activeArkadeAccountId })
        : arkadeDisabledQueryKey('recoverable-vtxo-fee'),
    enabled,
    queryFn: () =>
      withReadyArkadeWorker(() => getArkadeWorker().getRecoverableVtxoFeeEstimate()),
    staleTime: ARKADE_FEE_ESTIMATE_STALE_MS,
  })
}

export function useArkadeOffboardFeeQuery(params: {
  enabled: boolean
  destinationAddress: string
  amountSats?: number
}) {
  const { networkMode, activeWalletId, activeArkadeAccountId, sessionReady } =
    useArkadeQueryBase()
  const destinationTrimmed = params.destinationAddress.trim()
  const enabled =
    params.enabled && sessionReady && destinationTrimmed.length > 0

  return useQuery({
    queryKey:
      activeWalletId != null &&
      activeArkadeAccountId != null &&
      isArkadeSupportedNetworkMode(networkMode)
        ? arkadeOffboardFeeQueryKey({ walletId: activeWalletId, networkMode, arkadeAccountId: activeArkadeAccountId }, 
            destinationTrimmed,
            params.amountSats,
          )
        : arkadeDisabledQueryKey('exit-fee-offboard'),
    enabled,
    queryFn: () =>
      withReadyArkadeWorker(() => {
        const estimateParams: ArkadeOffboardFeeEstimateParams = {
          destinationAddress: destinationTrimmed,
        }
        if (params.amountSats != null) {
          estimateParams.amountSats = params.amountSats
        }
        return getArkadeWorker().getArkadeOffboardFeeEstimateView(estimateParams)
      }),
    // Field tracking can miss the settled quote, so the panel stays on Loading
    // until some other state update (editing the amount) re-renders it.
    notifyOnChangeProps: 'all',
    placeholderData: keepPreviousData,
    staleTime: ARKADE_FEE_ESTIMATE_STALE_MS,
  })
}

export function useArkadeAutonomousModeStatusQuery() {
  const { networkMode, activeWalletId, activeArkadeAccountId, sessionReady } =
    useArkadeQueryBase()

  return useQuery({
    queryKey: walletScopedQueryKey(
      activeWalletId,
      networkMode,
      activeArkadeAccountId,
      arkadeAutonomousModeStatusQueryKey,
      'autonomous-mode',
    ),
    enabled: sessionReady,
    queryFn: () =>
      withReadyArkadeWorker(() => getArkadeWorker().getAutonomousModeStatus()),
    staleTime: ARKADE_SESSION_POLL_STALE_MS,
  })
}

export function useArkadeAutonomousModeMutation() {
  const queryClient = useQueryClient()
  const { networkMode, activeWalletId, activeArkadeAccountId } = useArkadeQueryBase()

  return useMutation({
    mutationFn: async (nextActive: boolean) => {
      await withReadyArkadeWorker(async () => {
        if (nextActive) {
          await getArkadeWorker().enterAutonomousMode()
        } else {
          await getArkadeWorker().exitAutonomousMode()
        }
      })
    },
    onSuccess: async () => {
      if (
        activeWalletId != null &&
        activeArkadeAccountId != null &&
        isArkadeSupportedNetworkMode(networkMode)
      ) {
        await queryClient.invalidateQueries({
          queryKey: arkadeAutonomousModeStatusQueryKey({ walletId: activeWalletId, networkMode, arkadeAccountId: activeArkadeAccountId }),
        })
        await invalidateOperatorTrustQueries(
          queryClient,
          activeWalletId,
          networkMode,
          activeArkadeAccountId,
        )
        await queryClient.invalidateQueries({
          queryKey: arkadeExitCandidatesQueryKey({ walletId: activeWalletId, networkMode, arkadeAccountId: activeArkadeAccountId }),
        })
      }
    },
    onError: (error) => {
      toast.error(
        error instanceof Error ? error.message : 'Could not update autonomous mode',
      )
    },
  })
}

export function useArkadeAutonomousModeActive(): boolean {
  return useArkadeAutonomousModeStatusQuery().data?.active ?? false
}

async function invalidateOperatorTrustQueries(
  queryClient: ReturnType<typeof useQueryClient>,
  walletId: number,
  networkMode: ArkadeSupportedNetworkMode,
  arkadeAccountId: string,
): Promise<void> {
  await queryClient.invalidateQueries({
    queryKey: arkadeOperatorTrustStatusQueryKey({ walletId, networkMode, arkadeAccountId }),
  })
  await queryClient.invalidateQueries({
    queryKey: arkadeOperatorConfigDiffQueryKey({ walletId, networkMode, arkadeAccountId }),
  })
  await queryClient.invalidateQueries({
    queryKey: arkadeOperatorInfoViewQueryKey({ walletId, networkMode, arkadeAccountId }),
  })
}

export function useOperatorTrustStatusQuery() {
  const { networkMode, activeWalletId, activeArkadeAccountId, sessionReady } =
    useArkadeQueryBase()

  return useQuery({
    queryKey: walletScopedQueryKey(
      activeWalletId,
      networkMode,
      activeArkadeAccountId,
      arkadeOperatorTrustStatusQueryKey,
      'operator-trust-status',
    ),
    enabled: sessionReady,
    queryFn: () =>
      withReadyArkadeWorker(() => getArkadeWorker().getOperatorTrustStatus()),
    staleTime: ARKADE_SESSION_POLL_STALE_MS,
  })
}

export function useOperatorInfoViewQuery() {
  const { networkMode, activeWalletId, activeArkadeAccountId, sessionReady } =
    useArkadeQueryBase()

  return useQuery({
    queryKey: walletScopedQueryKey(
      activeWalletId,
      networkMode,
      activeArkadeAccountId,
      arkadeOperatorInfoViewQueryKey,
      'operator-info-view',
    ),
    enabled: sessionReady,
    queryFn: () => withReadyArkadeWorker(() => getArkadeWorker().getOperatorInfoView()),
    staleTime: ARKADE_SLOW_METADATA_STALE_MS,
  })
}

export function useOperatorConfigDiffQuery(enabled: boolean) {
  const { networkMode, activeWalletId, activeArkadeAccountId, sessionReady } =
    useArkadeQueryBase()

  return useQuery({
    queryKey: walletScopedQueryKey(
      activeWalletId,
      networkMode,
      activeArkadeAccountId,
      arkadeOperatorConfigDiffQueryKey,
      'operator-config-diff',
    ),
    enabled: sessionReady && enabled,
    queryFn: () =>
      withReadyArkadeWorker(() => getArkadeWorker().getOperatorConfigDiff()),
    staleTime: ARKADE_SLOW_METADATA_STALE_MS,
  })
}

export function useAcceptOperatorConfigMutation() {
  const queryClient = useQueryClient()
  const { networkMode, activeWalletId, activeArkadeAccountId } = useArkadeQueryBase()

  return useMutation({
    mutationFn: async () => {
      try {
        await withReadyArkadeWorker(async () => {
          await getArkadeWorker().acceptPendingOperatorConfig()
        })
      } catch (error) {
        if (
          isOperatorTrustPendingDigestChangedError(error) &&
          activeWalletId != null &&
          activeArkadeAccountId != null &&
          isArkadeSupportedNetworkMode(networkMode)
        ) {
          await refreshArkadeStoreFromLoadedWasm(activeArkadeAccountId, activeWalletId)
          await orchestrateArkadeSave({
            walletId: activeWalletId,
            networkMode,
            arkadeAccountId: activeArkadeAccountId,
          })
          await invalidateOperatorTrustQueries(
            queryClient,
            activeWalletId,
            networkMode,
            activeArkadeAccountId,
          )
          await queryClient.invalidateQueries({
            queryKey: arkadeAutonomousModeStatusQueryKey({ walletId: activeWalletId, networkMode, arkadeAccountId: activeArkadeAccountId }),
          })
        }
        throw error
      }
      if (
        activeWalletId != null &&
        activeArkadeAccountId != null &&
        isArkadeSupportedNetworkMode(networkMode)
      ) {
        await refreshArkadeStoreFromLoadedWasm(activeArkadeAccountId, activeWalletId)
        await orchestrateArkadeSave({
          walletId: activeWalletId,
          networkMode,
          arkadeAccountId: activeArkadeAccountId,
        })
      }
    },
    onSuccess: async () => {
      if (
        activeWalletId != null &&
        activeArkadeAccountId != null &&
        isArkadeSupportedNetworkMode(networkMode)
      ) {
        await invalidateOperatorTrustQueries(
          queryClient,
          activeWalletId,
          networkMode,
          activeArkadeAccountId,
        )
        await queryClient.invalidateQueries({
          queryKey: arkadeAutonomousModeStatusQueryKey({ walletId: activeWalletId, networkMode, arkadeAccountId: activeArkadeAccountId }),
        })
        await queryClient.invalidateQueries({
          queryKey: arkadeBalanceQueryKey({ walletId: activeWalletId, networkMode, arkadeAccountId: activeArkadeAccountId }),
        })
      }
    },
    onError: (error) => {
      if (isOperatorTrustPendingDigestChangedError(error)) {
        toast.info(operatorTrustPendingDigestChangedMessage(error))
        return
      }
      toast.error(
        error instanceof Error ? error.message : 'Could not accept operator configuration',
      )
    },
  })
}

export function useReviewOperatorConfigInAutonomousMutation() {
  const queryClient = useQueryClient()
  const { networkMode, activeWalletId, activeArkadeAccountId } = useArkadeQueryBase()

  return useMutation({
    mutationFn: () =>
      withReadyArkadeWorker(() =>
        getArkadeWorker().reviewOperatorConfigInAutonomousMode(),
      ),
    onSuccess: async () => {
      if (
        activeWalletId != null &&
        activeArkadeAccountId != null &&
        isArkadeSupportedNetworkMode(networkMode)
      ) {
        await invalidateOperatorTrustQueries(
          queryClient,
          activeWalletId,
          networkMode,
          activeArkadeAccountId,
        )
        await queryClient.invalidateQueries({
          queryKey: arkadeAutonomousModeStatusQueryKey({ walletId: activeWalletId, networkMode, arkadeAccountId: activeArkadeAccountId }),
        })
      }
    },
    onError: (error) => {
      toast.error(
        error instanceof Error
          ? error.message
          : 'Could not enter autonomous mode for operator review',
      )
    },
  })
}

export function useArkadeUnilateralExitTopologyQuery(params: {
  enabled: boolean
  vtxoOutpoints: ArkadeVtxoOutpoint[]
}) {
  const { networkMode, activeWalletId, activeArkadeAccountId, sessionReady } =
    useArkadeQueryBase()
  const sortedOutpoints = sortArkadeVtxoOutpoints(params.vtxoOutpoints)
  const enabled = params.enabled && sessionReady

  return useQuery({
    queryKey:
      activeWalletId != null &&
      activeArkadeAccountId != null &&
      isArkadeSupportedNetworkMode(networkMode)
        ? arkadeUnilateralExitTopologyQueryKey({ walletId: activeWalletId, networkMode, arkadeAccountId: activeArkadeAccountId }, 
            sortedOutpoints,
          )
        : arkadeDisabledQueryKey('unilateral-exit-topology'),
    enabled,
    queryFn: () =>
      withReadyArkadeWorker(() =>
        getArkadeWorker().getUnilateralExitTopology({
          vtxoOutpoints: sortedOutpoints,
        }),
      ),
    placeholderData: sortedOutpoints.length > 0 ? keepPreviousData : undefined,
    staleTime: ARKADE_FEE_ESTIMATE_STALE_MS,
  })
}

export function useArkadeUnilateralExitBatchEstimateQuery(params: {
  enabled: boolean
  vtxoOutpoints: ArkadeVtxoOutpoint[]
  feeRateSatPerVb: number
}) {
  const { networkMode, activeWalletId, activeArkadeAccountId, sessionReady } =
    useArkadeQueryBase()
  const sortedOutpoints = sortArkadeVtxoOutpoints(params.vtxoOutpoints)
  const enabled =
    params.enabled && sessionReady && sortedOutpoints.length > 0

  return useQuery({
    queryKey:
      activeWalletId != null &&
      activeArkadeAccountId != null &&
      isArkadeSupportedNetworkMode(networkMode)
        ? arkadeUnilateralExitBatchEstimateQueryKey({ walletId: activeWalletId, networkMode, arkadeAccountId: activeArkadeAccountId }, 
            sortedOutpoints,
            params.feeRateSatPerVb,
          )
        : arkadeDisabledQueryKey('unilateral-exit-batch-estimate'),
    enabled,
    queryFn: () =>
      withReadyArkadeWorker(() =>
        getArkadeWorker().estimateUnilateralExitBatch({
          vtxoOutpoints: sortedOutpoints,
          feeRateSatPerVb: params.feeRateSatPerVb,
        }),
      ),
    refetchInterval: (query) =>
      query.state.data?.bumperSufficient ? false : ARKADE_BUMPER_FUNDING_POLL_MS,
    staleTime: ARKADE_FEE_ESTIMATE_STALE_MS,
  })
}

export function useArkadeUnilateralExitProgressQuery(params: {
  enabled: boolean
  vtxoOutpoints: ArkadeVtxoOutpoint[]
  /** When true, the XState actor owns progress reads; this query is display cache only. */
  unilateralExitJobActive?: boolean
}) {
  const { networkMode, activeWalletId, activeArkadeAccountId, sessionReady } =
    useArkadeQueryBase()
  const sortedOutpoints = sortArkadeVtxoOutpoints(params.vtxoOutpoints)
  const unilateralExitJobActive = params.unilateralExitJobActive === true
  const enabled = unilateralExitProgressQueryShouldFetch({
    enabled: params.enabled && sessionReady && sortedOutpoints.length > 0,
    unilateralExitJobActive,
  })
  const progressPollMs = isArkadeSupportedNetworkMode(networkMode)
    ? unilateralExitProgressPollMs(networkMode)
    : UNILATERAL_EXIT_PROGRESS_POLL_MS
  const progressIdlePollMs = isArkadeSupportedNetworkMode(networkMode)
    ? unilateralExitProgressIdlePollMs(networkMode)
    : UNILATERAL_EXIT_PROGRESS_IDLE_POLL_MS

  return useQuery({
    queryKey:
      activeWalletId != null &&
      activeArkadeAccountId != null &&
      isArkadeSupportedNetworkMode(networkMode)
        ? arkadeUnilateralExitProgressQueryKey({ walletId: activeWalletId, networkMode, arkadeAccountId: activeArkadeAccountId }, 
            sortedOutpoints,
          )
        : arkadeDisabledQueryKey('unilateral-exit-progress'),
    enabled,
    queryFn: () =>
      withReadyArkadeWorker(() =>
        getArkadeWorker().getUnilateralExitProgress({
          vtxoOutpoints: sortedOutpoints,
        }),
      ),
    refetchInterval: (query) =>
      unilateralExitProgressQueryRefetchInterval({
        enabled,
        unilateralExitJobActive,
        branchComplete:
          query.state.data != null && isUnilateralExitBranchComplete(query.state.data),
        waitingForConfirmation: isUnilateralExitProgressWaitingForConfirmation(
          query.state.data,
        ),
        progressPollMs,
        progressIdlePollMs,
      }),
    staleTime: 0,
  })
}
