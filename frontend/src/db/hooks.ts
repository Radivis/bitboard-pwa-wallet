import { useQuery, useMutation, useMutationState, useQueryClient } from '@tanstack/react-query'
import { useWalletStore } from '@/stores/walletStore'
import { getDatabase, ensureSchemaAndDataMigrated } from './database'
import { completeGuide, getGuideCompletedAt } from './guide-progress'
import { getAllBookmarkSlugs, setArticleBookmark } from './library-articles'
import { listLibraryHistory } from './library-history'
import { walletHasNoMnemonicBackupFlag } from './wallet-no-mnemonic-backup'
import { deleteWalletCompletely } from './wallet-persistence'
import { guideKeys, libraryKeys, walletKeys } from './query-keys'
import type { NewWallet, WalletUpdate } from './schema'
import { mapDbWalletToDomain } from './wallet-domain-mapper'
import { invalidateWalletRelatedQueriesAndNotifyOtherTabs } from '@/lib/wallet/wallet-query-cache-sync'

export function useWallets() {
  return useQuery({
    queryKey: walletKeys.all,
    queryFn: async () => {
      await ensureSchemaAndDataMigrated()
      const rows = await getDatabase().selectFrom('wallets').selectAll().execute()
      return rows.map(mapDbWalletToDomain)
    },
    refetchOnWindowFocus: 'always',
  })
}

export function useWallet(walletId: number | null) {
  return useQuery({
    queryKey: walletId === null ? walletKeys.detailNone : walletKeys.byId(walletId),
    queryFn: async () => {
      await ensureSchemaAndDataMigrated()
      const wallet = await getDatabase()
        .selectFrom('wallets')
        .selectAll()
        .where('wallet_id', '=', walletId!)
        .executeTakeFirst()
      return wallet != null ? mapDbWalletToDomain(wallet) : null
    },
    enabled: walletId !== null,
    refetchOnWindowFocus: 'always',
  })
}

export function useAddWallet() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (wallet: NewWallet) => {
      await ensureSchemaAndDataMigrated()
      const insertResult = await getDatabase()
        .insertInto('wallets')
        .values(wallet)
        .executeTakeFirstOrThrow()
      return Number(insertResult.insertId)
    },
    onSuccess: () => {
      invalidateWalletRelatedQueriesAndNotifyOtherTabs(queryClient)
    },
  })
}

export function useUpdateWallet() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({
      walletId,
      walletChanges,
    }: {
      walletId: number
      walletChanges: WalletUpdate
    }) => {
      await ensureSchemaAndDataMigrated()
      await getDatabase()
        .updateTable('wallets')
        .set(walletChanges)
        .where('wallet_id', '=', walletId)
        .execute()
    },
    onSuccess: () => {
      invalidateWalletRelatedQueriesAndNotifyOtherTabs(queryClient)
    },
  })
}

/**
 * Abort the on-chain scan, Bark, and Arkade, then remove the active wallet row and its secrets.
 * Dynamic imports avoid a module cycle: this module is re-exported from `@/db`,
 * which the session services import.
 * `abandonInFlightOnchainSync` detaches a stalled Esplora scan instead of waiting for it.
 * `abortOnchainSyncAwaitsForTeardown` unblocks a stuck scan or changeset export.
 * A descriptor write that has started is awaited via `awaitOnchainSaveQuiescence`
 * before the row is removed.
 */
export async function deleteActiveWalletRecord(walletId: number): Promise<void> {
  const activeWalletId = useWalletStore.getState().activeWalletId
  if (walletId !== activeWalletId) {
    throw new Error('Only the active wallet can be deleted')
  }
  const {
    abandonInFlightOnchainSync,
    abortOnchainSyncAwaitsForTeardown,
    awaitOnchainSaveQuiescence,
  } = await import('@/lib/wallet/lifecycle/onchain-sync-lifecycle-orchestrator')
  const { abortBarkSessionForWalletDeletion } = await import(
    '@/lib/bark/bark-session-service'
  )
  const { discardArkadeSessionForWalletDeletion } = await import(
    '@/lib/arkade/arkade-session-service'
  )
  abortOnchainSyncAwaitsForTeardown()
  await abandonInFlightOnchainSync()
  abortBarkSessionForWalletDeletion()
  await discardArkadeSessionForWalletDeletion()
  await awaitOnchainSaveQuiescence()
  await ensureSchemaAndDataMigrated()
  await deleteWalletCompletely(getDatabase(), walletId)
}

/**
 * Deletes the active wallet and finalizes the session.
 * The store owns abort, row removal, cache invalidation, worker teardown, and the toast.
 * This mutation still rejects when `walletId` is not the active wallet, and it
 * refreshes the caller's query client after the store finishes.
 * The store is imported on call so this module can stay free of that cycle:
 * the store imports `deleteActiveWalletRecord` from here.
 */
export function useDeleteWallet() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (walletId: number) => {
      if (walletId !== useWalletStore.getState().activeWalletId) {
        throw new Error('Only the active wallet can be deleted')
      }
      const { useWalletDeletionStore } = await import('@/stores/walletDeletionStore')
      await useWalletDeletionStore.getState().deleteActiveWallet()
    },
    onSuccess: () => {
      invalidateWalletRelatedQueriesAndNotifyOtherTabs(queryClient)
    },
  })
}

export function useWalletNoMnemonicBackupFlag(walletId: number | null) {
  return useQuery({
    queryKey:
      walletId === null
        ? walletKeys.noMnemonicBackupNone
        : walletKeys.noMnemonicBackup(walletId),
    queryFn: async () => {
      await ensureSchemaAndDataMigrated()
      if (walletId === null) return false
      return walletHasNoMnemonicBackupFlag(getDatabase(), walletId)
    },
    enabled: walletId !== null,
    refetchOnWindowFocus: 'always',
  })
}

export function useGuideCompletedAt(guideId: string) {
  return useQuery({
    queryKey: guideKeys.completedAt(guideId),
    queryFn: async () => {
      await ensureSchemaAndDataMigrated()
      return getGuideCompletedAt(getDatabase(), guideId)
    },
  })
}

export function useCompleteGuide() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (guideId: string) => {
      await ensureSchemaAndDataMigrated()
      return completeGuide(getDatabase(), guideId, new Date().toISOString())
    },
    onSuccess: (completedAt, guideId) => {
      queryClient.setQueryData(guideKeys.completedAt(guideId), completedAt)
    },
  })
}

export function useLibraryBookmarks() {
  return useQuery({
    queryKey: libraryKeys.bookmarks,
    queryFn: async () => {
      await ensureSchemaAndDataMigrated()
      const slugs = await getAllBookmarkSlugs(getDatabase())
      return new Set(slugs)
    },
  })
}

type SetArticleBookmarkInput = {
  articleSlug: string
  isBookmarked: boolean
}

function articleSlugFromBookmarkMutation(variables: unknown): string | undefined {
  if (typeof variables !== 'object' || variables == null || !('articleSlug' in variables)) return undefined
  const articleSlug = variables.articleSlug
  return typeof articleSlug === 'string' ? articleSlug : undefined
}

export function useSetArticleBookmark() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationKey: libraryKeys.setBookmark,
    mutationFn: async (params: SetArticleBookmarkInput) => {
      await ensureSchemaAndDataMigrated()
      await setArticleBookmark(getDatabase(), params.articleSlug, params.isBookmarked)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: libraryKeys.bookmarks })
    },
  })
}

/** Slugs with a bookmark save in flight, across every list and the article page. */
export function usePendingBookmarkSlugs(): ReadonlySet<string> {
  const pendingSlugs = useMutationState({
    filters: { mutationKey: libraryKeys.setBookmark, status: 'pending' },
    select: (mutation) => articleSlugFromBookmarkMutation(mutation.state.variables),
  })
  return new Set(pendingSlugs.filter((slug): slug is string => slug != null))
}

export function useLibraryHistory(limit: number) {
  return useQuery({
    queryKey: libraryKeys.history(limit),
    queryFn: async () => {
      await ensureSchemaAndDataMigrated()
      return listLibraryHistory(getDatabase(), limit)
    },
  })
}
