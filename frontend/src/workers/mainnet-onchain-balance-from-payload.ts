import type { EncryptedBlob } from '@/lib/shared/encrypted-blob-types'
import { withPersistedChainMismatchRetry } from '@/lib/wallet/persisted-chain-mismatch'
import {
  parseWalletPayloadJson,
  type DescriptorWalletData,
} from '@/lib/wallet/wallet-domain-types'
import type { BalanceInfo } from '@/workers/crypto-types'
import type { MainnetOnChainBalanceFromPayload } from '@/workers/crypto-api'

export interface MainnetBalanceSession {
  getBalance: () => Promise<BalanceInfo>
  free: () => void
}

export interface SumMainnetOnChainBalanceDeps {
  decrypt: (encrypted: EncryptedBlob) => Promise<string>
  openSession: (params: {
    externalDescriptor: string
    internalDescriptor: string
    network: 'bitcoin'
    changesetJson: string
    useEmptyChain: boolean
  }) => Promise<MainnetBalanceSession>
}

/**
 * Decrypts one payload and sums BDK `totalSats` for every mainnet descriptor row.
 * An empty-chain retry means the persisted changeset was rejected, so the total is discarded.
 * Callers receive only the sum and the unverifiable flag.
 */
export async function sumMainnetOnChainBalanceFromEncryptedPayload(
  deps: SumMainnetOnChainBalanceDeps,
  encryptedPayload: EncryptedBlob,
): Promise<MainnetOnChainBalanceFromPayload> {
  const plaintext = await deps.decrypt(encryptedPayload)
  const payload = parseWalletPayloadJson(plaintext)
  const mainnetDescriptorWallets = payload.descriptorWallets.filter(
    (descriptorWallet) => descriptorWallet.network === 'bitcoin',
  )

  let totalSats = 0
  for (const descriptorWallet of mainnetDescriptorWallets) {
    const rowTotal = await sumOneMainnetDescriptorWallet(deps, descriptorWallet)
    if (rowTotal === 'unverifiable') {
      return { totalSats: 0, unverifiable: true }
    }
    totalSats += rowTotal
  }

  return { totalSats, unverifiable: false }
}

async function sumOneMainnetDescriptorWallet(
  deps: SumMainnetOnChainBalanceDeps,
  descriptorWallet: DescriptorWalletData,
): Promise<number | 'unverifiable'> {
  const { result: session, usedEmptyChainFallback } = await withPersistedChainMismatchRetry(
    deps.openSession,
    {
      externalDescriptor: descriptorWallet.externalDescriptor,
      internalDescriptor: descriptorWallet.internalDescriptor,
      network: 'bitcoin',
      changesetJson: descriptorWallet.changeSet,
      useEmptyChain: false,
    },
  )

  try {
    if (usedEmptyChainFallback) {
      return 'unverifiable'
    }
    const balance = await session.getBalance()
    return balance.totalSats
  } finally {
    session.free()
  }
}
