import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Kysely } from 'kysely'
import type { Database } from '@/db/schema'
import { createTestDatabase } from '@/db/test-helpers'

let testDb: Kysely<Database>

const abortBarkSessionForWalletDeletion = vi.hoisted(() => vi.fn())
const discardArkadeSessionForWalletDeletion = vi.hoisted(() => vi.fn())
const abandonInFlightOnchainSync = vi.hoisted(() => vi.fn())
const finalizeWalletDeletion = vi.hoisted(() => vi.fn())
const toastSuccess = vi.hoisted(() => vi.fn())
const toastError = vi.hoisted(() => vi.fn())
const navigate = vi.hoisted(() => vi.fn())

vi.mock('@/db/database', () => ({
  getDatabase: () => testDb,
  ensureSchemaAndDataMigrated: async () => {},
}))

vi.mock('@/lib/bark/bark-session-service', () => ({
  abortBarkSessionForWalletDeletion: () => abortBarkSessionForWalletDeletion(),
}))

vi.mock('@/lib/arkade/arkade-session-service', () => ({
  discardArkadeSessionForWalletDeletion: () => discardArkadeSessionForWalletDeletion(),
}))

vi.mock('@/lib/wallet/lifecycle/onchain-sync-lifecycle-orchestrator', () => ({
  abandonInFlightOnchainSync: () => abandonInFlightOnchainSync(),
  abortOnchainSyncAwaitsForTeardown: () => undefined,
  awaitOnchainSaveQuiescence: async () => undefined,
}))

vi.mock('@/lib/wallet/wallet-delete-finalize', () => ({
  finalizeWalletDeletion: (...args: unknown[]) => finalizeWalletDeletion(...args),
}))

vi.mock('sonner', () => ({
  toast: {
    success: (...args: unknown[]) => toastSuccess(...args),
    error: (...args: unknown[]) => toastError(...args),
  },
}))

import { registerAppRouter } from '@/lib/shared/app-router'
import { useWalletDeletionStore } from '@/stores/walletDeletionStore'
import { useWalletStore } from '@/stores/walletStore'

async function insertWallet(name: string): Promise<number> {
  const insertResult = await testDb
    .insertInto('wallets')
    .values({ name, created_at: new Date().toISOString() })
    .executeTakeFirstOrThrow()
  return Number(insertResult.insertId)
}

describe('walletDeletionStore', () => {
  beforeEach(async () => {
    abortBarkSessionForWalletDeletion.mockReset()
    discardArkadeSessionForWalletDeletion.mockReset()
    discardArkadeSessionForWalletDeletion.mockResolvedValue(undefined)
    abandonInFlightOnchainSync.mockReset()
    abandonInFlightOnchainSync.mockResolvedValue(undefined)
    finalizeWalletDeletion.mockReset()
    finalizeWalletDeletion.mockResolvedValue(undefined)
    toastSuccess.mockReset()
    toastError.mockReset()
    navigate.mockReset()
    testDb = await createTestDatabase()
    registerAppRouter({
      state: { location: { pathname: '/wallet/management' } },
      navigate,
    })
    useWalletStore.getState().resetWallet()
    useWalletDeletionStore.setState({ phase: 'idle', deletingWalletId: null })
  })

  afterEach(async () => {
    await testDb.destroy()
  })

  it('returns while on-chain, Bark, and Arkade syncs are still pending and aborts them before deleting the row', async () => {
    const deletedWalletId = await insertWallet('Main')
    const nextWalletId = await insertWallet('Other')
    useWalletStore.getState().setActiveWallet(deletedWalletId)
    const stuckOnchainSync = new Promise<void>(() => {})
    const stuckBarkSync = new Promise<void>(() => {})
    const stuckArkadeSync = new Promise<void>(() => {})
    const abortOrder: string[] = []
    abandonInFlightOnchainSync.mockImplementation(async () => {
      abortOrder.push('onchain')
      void stuckOnchainSync
    })
    abortBarkSessionForWalletDeletion.mockImplementation(() => {
      abortOrder.push('bark')
      void stuckBarkSync
    })
    discardArkadeSessionForWalletDeletion.mockImplementation(async () => {
      abortOrder.push('arkade')
      const rowDuringAbort = await testDb
        .selectFrom('wallets')
        .select('wallet_id')
        .where('wallet_id', '=', deletedWalletId)
        .executeTakeFirst()
      expect(rowDuringAbort).toBeDefined()
      void stuckArkadeSync
    })

    await useWalletDeletionStore.getState().deleteActiveWallet()

    expect(abortOrder).toEqual(['onchain', 'bark', 'arkade'])
    const deletedRow = await testDb
      .selectFrom('wallets')
      .select('wallet_id')
      .where('wallet_id', '=', deletedWalletId)
      .executeTakeFirst()
    expect(deletedRow).toBeUndefined()
    await expect(
      Promise.race([stuckOnchainSync.then(() => 'settled'), Promise.resolve('pending')]),
    ).resolves.toBe('pending')
    await expect(Promise.race([stuckBarkSync.then(() => 'settled'), Promise.resolve('pending')])).resolves.toBe(
      'pending',
    )
    await expect(
      Promise.race([stuckArkadeSync.then(() => 'settled'), Promise.resolve('pending')]),
    ).resolves.toBe('pending')
    expect(finalizeWalletDeletion).toHaveBeenCalledWith({
      deletedWalletId,
      wasActiveWallet: true,
      nextActiveWalletId: nextWalletId,
    })
    expect(navigate).not.toHaveBeenCalled()
    expect(toastSuccess).toHaveBeenCalledWith('Deleted Main')
    expect(useWalletDeletionStore.getState().phase).toBe('idle')
  })

  it('stays deleting until the run finishes and a second call joins the same promise', async () => {
    const walletId = await insertWallet('Only')
    useWalletStore.getState().setActiveWallet(walletId)
    let releaseArkadeAbort: () => void = () => {}
    discardArkadeSessionForWalletDeletion.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          releaseArkadeAbort = resolve
        }),
    )

    const firstDeletion = useWalletDeletionStore.getState().deleteActiveWallet()
    try {
      expect(useWalletDeletionStore.getState().phase).toBe('deleting')
      expect(useWalletDeletionStore.getState().deletingWalletId).toBe(walletId)

      const secondDeletion = useWalletDeletionStore.getState().deleteActiveWallet()
      expect(secondDeletion).toBe(firstDeletion)
      await vi.waitFor(() => expect(abortBarkSessionForWalletDeletion).toHaveBeenCalledTimes(1))

      releaseArkadeAbort()
      await firstDeletion
      await secondDeletion

      expect(useWalletDeletionStore.getState().phase).toBe('idle')
      expect(useWalletDeletionStore.getState().deletingWalletId).toBeNull()
      expect(navigate).not.toHaveBeenCalled()
    } finally {
      releaseArkadeAbort()
      await firstDeletion.catch(() => undefined)
    }
  })

  it('returns to idle when deletion fails', async () => {
    const walletId = await insertWallet('Main')
    useWalletStore.getState().setActiveWallet(walletId)
    discardArkadeSessionForWalletDeletion.mockRejectedValue(new Error('sync abort failed'))

    await expect(useWalletDeletionStore.getState().deleteActiveWallet()).rejects.toThrow(
      'sync abort failed',
    )

    expect(useWalletDeletionStore.getState().phase).toBe('idle')
    expect(finalizeWalletDeletion).not.toHaveBeenCalled()
    expect(navigate).not.toHaveBeenCalled()
    expect(toastError).toHaveBeenCalled()
    const remainingRow = await testDb
      .selectFrom('wallets')
      .select('wallet_id')
      .where('wallet_id', '=', walletId)
      .executeTakeFirst()
    expect(remainingRow).toBeDefined()
  })
})
