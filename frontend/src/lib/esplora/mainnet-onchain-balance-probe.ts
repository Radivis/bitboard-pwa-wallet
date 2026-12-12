import { getDatabase } from '@/db/database'
import { getWalletSecretsEncrypted } from '@/db/wallet-persistence'
import { awaitInFlightWalletSecretsWrites } from '@/db/wallet-secrets-write-tracker'
import { appQueryClient } from '@/lib/shared/app-query-client'
import { ensureSecretsChannel } from '@/workers/secrets-channel'
import { useCryptoStore } from '@/stores/cryptoStore'
import { useWalletStore } from '@/stores/walletStore'

/**
 * Probe could not read a trustworthy mainnet balance (e.g. persisted chain mismatch
 * recovered via empty chain). Destructive flows must not treat this as zero balance.
 */
export class MainnetBalanceProbeUnverifiableError extends Error {
  constructor() {
    super(
      'Could not verify mainnet on-chain balance because persisted wallet data does not match the expected network. Repair or sync this wallet before continuing.',
    )
    this.name = 'MainnetBalanceProbeUnverifiableError'
  }
}

function walletDisplayName(walletRow: { walletId: number; name: string }): string {
  const trimmed = walletRow.name.trim()
  return trimmed.length > 0 ? trimmed : `Wallet ${walletRow.walletId}`
}

/**
 * Avoid CAS races with background Esplora sync / bootstrap before a read-only probe.
 * Ephemeral wallet sessions do not mutate the global WASM slot, so we must not persist
 * changesets here (that collides with `persistPostEsploraSyncDescriptorWalletState`).
 */
export async function prepareMainnetBalanceProbePreflight(): Promise<void> {
  await appQueryClient.cancelQueries()
  await awaitInFlightWalletSecretsWrites()
}

function assertActiveWalletLoadedForProbe(): void {
  const { activeWalletId } = useWalletStore.getState()
  if (activeWalletId == null) {
    throw new Error('No active wallet loaded for mainnet balance probe')
  }
}

/**
 * The crypto worker decrypts the payload and opens the sessions.
 * This function receives only the satoshi total, or throws when that total cannot be trusted.
 */
async function readMainnetOnChainSatsForWallet(walletId: number): Promise<number> {
  const encryptedBlobs = await getWalletSecretsEncrypted(getDatabase(), walletId)
  const { sumMainnetOnChainBalanceFromEncryptedPayload } = useCryptoStore.getState()
  const probeResult = await sumMainnetOnChainBalanceFromEncryptedPayload({
    encryptedPayload: encryptedBlobs.payload,
  })
  if (probeResult.unverifiable) {
    throw new MainnetBalanceProbeUnverifiableError()
  }
  return probeResult.totalSats
}

/**
 * Sums BDK-reported on-chain balance for every mainnet (`bitcoin`) descriptor wallet.
 * Uses ephemeral WASM wallet sessions so the global active wallet slot is not overwritten.
 * Ignores Lightning / NWC entirely.
 */
export async function sumMainnetOnChainSatsForWallet(params: {
  walletId: number
}): Promise<number> {
  const { walletId } = params
  assertActiveWalletLoadedForProbe()
  await prepareMainnetBalanceProbePreflight()
  await ensureSecretsChannel()
  return readMainnetOnChainSatsForWallet(walletId)
}

export type MainnetPositiveWalletRow = {
  walletId: number
  /** Display name from the wallets table */
  name: string
  /** Sum of on-chain mainnet sats for that wallet (BDK-reported; Lightning not included). */
  totalSats: number
}

export type MainnetBalanceProbeSummary = {
  positiveBalanceRows: MainnetPositiveWalletRow[]
  /** Wallets whose mainnet balance could not be verified (e.g. corrupted persisted changeset). */
  unverifiableWalletNames: string[]
}

/**
 * Probes each wallet in order using ephemeral sessions only (read-only; no secrets CAS writes).
 */
export async function listWalletsWithPositiveMainnetOnChainBalance(params: {
  wallets: { walletId: number; name: string }[]
}): Promise<MainnetBalanceProbeSummary> {
  const { wallets } = params
  assertActiveWalletLoadedForProbe()
  await prepareMainnetBalanceProbePreflight()
  await ensureSecretsChannel()

  const positiveBalanceRows: MainnetPositiveWalletRow[] = []
  const unverifiableWalletNames: string[] = []

  for (const walletRow of wallets) {
    try {
      const totalSats = await readMainnetOnChainSatsForWallet(walletRow.walletId)
      if (totalSats > 0) {
        positiveBalanceRows.push({
          walletId: walletRow.walletId,
          name: walletDisplayName(walletRow),
          totalSats,
        })
      }
    } catch (err) {
      if (err instanceof MainnetBalanceProbeUnverifiableError) {
        unverifiableWalletNames.push(walletDisplayName(walletRow))
        continue
      }
      throw err
    }
  }

  return { positiveBalanceRows, unverifiableWalletNames }
}
