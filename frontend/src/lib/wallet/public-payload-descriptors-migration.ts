import type { WalletSecretsPayload } from '@/lib/wallet/wallet-domain-types'

/** Frozen copy of the extended private key prefixes this migration must not write. */
const EXTENDED_PRIVATE_KEY_PREFIXES = ['xprv', 'tprv'] as const

/**
 * Rewrites every stored descriptor to its public form.
 *
 * `toPublicDescriptor` is a no-op on a descriptor that is already public, so every
 * string is converted. A conversion error, or a result that still holds an extended
 * private key, fails the migration and leaves its marker unwritten.
 */
export async function publicizePayloadDescriptors(
  payload: WalletSecretsPayload,
  toPublicDescriptor: (descriptor: string) => Promise<string>,
): Promise<WalletSecretsPayload> {
  const descriptorWallets = []
  for (const descriptorWallet of payload.descriptorWallets) {
    descriptorWallets.push({
      ...descriptorWallet,
      externalDescriptor: assertPublicDescriptor(
        await toPublicDescriptor(descriptorWallet.externalDescriptor),
      ),
      internalDescriptor: assertPublicDescriptor(
        await toPublicDescriptor(descriptorWallet.internalDescriptor),
      ),
    })
  }
  return { ...payload, descriptorWallets }
}

function assertPublicDescriptor(descriptor: string): string {
  if (EXTENDED_PRIVATE_KEY_PREFIXES.some((prefix) => descriptor.includes(prefix))) {
    throw new Error('Converted descriptor still contains an extended private key')
  }
  return descriptor
}
