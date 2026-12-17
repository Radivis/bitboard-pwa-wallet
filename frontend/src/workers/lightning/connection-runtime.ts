import type { WalletSecretsPayload } from '@/lib/wallet/wallet-domain-types'
import type { LightningBackendService } from '@/lib/lightning/lightning-backend-service'

/**
 * `found`: the cached URI. `missing`: the payload was read and this id is not in it.
 * `not-cached`: the wallet was not read yet, or the id appeared after the last read.
 */
export type CachedConnectionLookup =
  | { kind: 'found'; connectionString: string }
  | { kind: 'missing' }
  | { kind: 'not-cached' }

/** One open NWC client. Retired means a newer read replaced it; it stays until its calls finish. */
type CachedNwcBackend = {
  connectionString: string
  backend: LightningBackendService
  /** Calls currently inside `withBackend` for this client. */
  activeCallCount: number
  /** No longer the client for this connection. Closed once `activeCallCount` hits zero. */
  retired: boolean
}

type CachedWalletConnections = {
  connectionStringById: Map<string, string>
  /**
   * Ids confirmed absent after a payload read. Looking one up throws without
   * decrypting again. An id this session has never seen stays out of the set,
   * so the session can re-read the payload once.
   */
  missingConnectionIds: Set<string>
}

/**
 * Connection strings and one NWC client per stored connection for this unlock.
 * Lock terminates the worker, which drops both with the worker heap.
 *
 * A client is retired when its URI changes, its connection is removed, its wallet is
 * forgotten, or another wallet's connection is used. A retired client closes once its
 * last call settles, so a pay that is already on the wire is not cut off.
 */
export type LightningConnectionRuntime = {
  remember(walletId: number, payload: WalletSecretsPayload): void
  lookupConnectionString(walletId: number, connectionId: string): CachedConnectionLookup
  markConnectionMissing(walletId: number, connectionId: string): void
  withBackend<T>(params: {
    walletId: number
    connectionId: string
    connectionString: string
    open: (connectionString: string) => LightningBackendService
    run: (backend: LightningBackendService) => Promise<T>
  }): Promise<T>
  forgetWallet(walletId: number): void
}

/** Close the relay socket once nothing is using a client that is no longer current. */
function closeIfRetiredAndIdle(cached: CachedNwcBackend): void {
  if (cached.retired && cached.activeCallCount === 0) {
    cached.backend.close()
  }
}

/**
 * Stop using this client. An idle client closes now. One with a pay still on the
 * wire stays open until that call's `finally` runs `closeIfRetiredAndIdle`.
 */
function retire(cached: CachedNwcBackend): void {
  cached.retired = true
  closeIfRetiredAndIdle(cached)
}

/**
 * Ids a later lookup should treat as absent.
 * Keeps ids already known missing, and adds ids that were in the previous payload
 * but are not in this one. Ids present now are removed, so a connection that was
 * removed and then added again is found on the next lookup.
 */
function missingIdsAfterRead(
  previous: CachedWalletConnections | undefined,
  connectionStringById: Map<string, string>,
): Set<string> {
  const missingConnectionIds = new Set(previous?.missingConnectionIds)
  for (const previousId of previous?.connectionStringById.keys() ?? []) {
    missingConnectionIds.add(previousId)
  }
  for (const presentId of connectionStringById.keys()) {
    missingConnectionIds.delete(presentId)
  }
  return missingConnectionIds
}

export function createLightningConnectionRuntime(): LightningConnectionRuntime {
  /** Latest connection strings per wallet, filled by `remember`. */
  const connectionsByWallet = new Map<number, CachedWalletConnections>()
  /** Open NWC clients, keyed by wallet and then by connection id. */
  const backendsByWallet = new Map<number, Map<string, CachedNwcBackend>>()

  /** Drop this wallet's clients. Idle ones close now; ones mid-call close when they finish. */
  function retireWalletBackends(walletId: number): void {
    const cachedBackends = backendsByWallet.get(walletId)
    if (cachedBackends == null) return
    backendsByWallet.delete(walletId)
    for (const cached of cachedBackends.values()) {
      retire(cached)
    }
  }

  /**
   * Keep relay sockets for one wallet. Using wallet B closes wallet A's idle
   * clients, so a switch does not leave the previous wallet connected.
   */
  function retireBackendsOfOtherWallets(walletId: number): void {
    for (const otherWalletId of [...backendsByWallet.keys()]) {
      if (otherWalletId !== walletId) {
        retireWalletBackends(otherWalletId)
      }
    }
  }

  /**
   * After a payload read, retire clients whose connection string changed or whose
   * connection was removed. An unchanged string keeps its open client.
   */
  function retireStaleBackends(walletId: number, connectionStringById: Map<string, string>): void {
    const cachedBackends = backendsByWallet.get(walletId)
    if (cachedBackends == null) return
    for (const [connectionId, cached] of cachedBackends) {
      if (connectionStringById.get(connectionId) !== cached.connectionString) {
        cachedBackends.delete(connectionId)
        retire(cached)
      }
    }
  }

  /**
   * The open client for this connection. Reuses it when the string is unchanged.
   * A cached client with a different string is retired before a new one opens.
   */
  function acquireBackend(
    walletId: number,
    connectionId: string,
    connectionString: string,
    open: (connectionString: string) => LightningBackendService,
  ): CachedNwcBackend {
    let cachedBackends = backendsByWallet.get(walletId)
    if (cachedBackends == null) {
      cachedBackends = new Map()
      backendsByWallet.set(walletId, cachedBackends)
    }
    const cached = cachedBackends.get(connectionId)
    if (cached != null && cached.connectionString === connectionString) {
      return cached
    }
    if (cached != null) {
      retire(cached)
    }
    const opened: CachedNwcBackend = {
      connectionString,
      backend: open(connectionString),
      activeCallCount: 0,
      retired: false,
    }
    cachedBackends.set(connectionId, opened)
    return opened
  }

  return {
    /** Store connection strings from a decrypted payload and retire clients that no longer match. */
    remember(walletId, payload) {
      const connectionStringById = new Map(
        payload.lightningNwcConnections.map(
          (storedConnection) => [storedConnection.id, storedConnection.connectionString] as const,
        ),
      )
      connectionsByWallet.set(walletId, {
        connectionStringById,
        missingConnectionIds: missingIdsAfterRead(
          connectionsByWallet.get(walletId),
          connectionStringById,
        ),
      })
      retireStaleBackends(walletId, connectionStringById)
    },

    /** `found` skips decrypt. `missing` throws. `not-cached` asks the session to re-read once. */
    lookupConnectionString(walletId, connectionId) {
      const cachedWallet = connectionsByWallet.get(walletId)
      const connectionString = cachedWallet?.connectionStringById.get(connectionId)
      if (connectionString != null) {
        return { kind: 'found', connectionString }
      }
      if (cachedWallet?.missingConnectionIds.has(connectionId)) {
        return { kind: 'missing' }
      }
      return { kind: 'not-cached' }
    },

    /** The re-read still lacked this id. Further calls throw without another decrypt. */
    markConnectionMissing(walletId, connectionId) {
      connectionsByWallet.get(walletId)?.missingConnectionIds.add(connectionId)
    },

    /**
     * Run one NWC call on this connection's client. Other wallets' clients are
     * retired first. The call is counted so a retire during it waits to close the socket.
     */
    async withBackend({ walletId, connectionId, connectionString, open, run }) {
      retireBackendsOfOtherWallets(walletId)
      const cached = acquireBackend(walletId, connectionId, connectionString, open)
      cached.activeCallCount += 1
      try {
        return await run(cached.backend)
      } finally {
        cached.activeCallCount -= 1
        closeIfRetiredAndIdle(cached)
      }
    },

    /** Wallet deleted: drop its connection strings and close its clients. */
    forgetWallet(walletId) {
      connectionsByWallet.delete(walletId)
      retireWalletBackends(walletId)
    },
  }
}
