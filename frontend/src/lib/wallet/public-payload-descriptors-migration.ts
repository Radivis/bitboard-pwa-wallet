import { useCryptoStore } from '@/stores/cryptoStore'
import type { WalletSecretsPayload } from '@/lib/wallet/wallet-domain-types'

/**
 * Rewrites every stored descriptor to its public form.
 *
 * `toPublicDescriptor` is a no-op on a descriptor that is already public, so every
 * string is converted. A conversion error fails the migration and leaves its marker unwritten.
 */
export async function publicizePayloadDescriptors(
  payload: WalletSecretsPayload,
): Promise<WalletSecretsPayload> {
  const toPublicDescriptor = useCryptoStore.getState().toPublicDescriptor
  const descriptorWallets = []
  for (const descriptorWallet of payload.descriptorWallets) {
    descriptorWallets.push({
      ...descriptorWallet,
      externalDescriptor: await toPublicDescriptor(descriptorWallet.externalDescriptor),
      internalDescriptor: await toPublicDescriptor(descriptorWallet.internalDescriptor),
    })
  }
  return { ...payload, descriptorWallets }
}
