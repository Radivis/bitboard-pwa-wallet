import {
  assertIso8601LastSuccessfulEsploraSyncAt,
  type AddressType,
  type BitcoinNetwork,
  type WalletSecretsPayload,
} from '@/lib/wallet/wallet-domain-types'

/** Sets `lastSuccessfulEsploraSyncAt` on the matching descriptor wallet. Other rows are copied. */
export function applyLastSuccessfulEsploraSyncAtToPayload(
  payload: WalletSecretsPayload,
  patch: {
    network: BitcoinNetwork
    addressType: AddressType
    accountId: number
    syncedAtIso: string
  },
): WalletSecretsPayload {
  assertIso8601LastSuccessfulEsploraSyncAt(patch.syncedAtIso)
  return {
    ...payload,
    descriptorWallets: payload.descriptorWallets.map((descriptorWallet) => {
      if (
        descriptorWallet.network !== patch.network ||
        descriptorWallet.addressType !== patch.addressType ||
        descriptorWallet.accountId !== patch.accountId
      ) {
        return descriptorWallet
      }
      return {
        ...descriptorWallet,
        lastSuccessfulEsploraSyncAt: patch.syncedAtIso,
      }
    }),
  }
}
