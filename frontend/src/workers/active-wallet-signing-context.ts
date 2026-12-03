import type { AddressType } from '@/lib/wallet/wallet-domain-types'
import type { EncryptedBlobMessage } from './secrets-channel-types'

export const NO_SIGNING_CONTEXT_MESSAGE = 'No signing context for the active wallet'

export interface ActiveWalletSigningContext {
  encryptedMnemonic: EncryptedBlobMessage
  addressType: AddressType
  accountId: number
}

export interface DecryptedSigningMaterial {
  mnemonic: string
  addressType: AddressType
  accountId: number
}

let activeWalletSigningContext: ActiveWalletSigningContext | null = null

export function setActiveWalletSigningContext(context: ActiveWalletSigningContext): void {
  activeWalletSigningContext = context
}

/** Keeps address type and account id. No-op when no wallet has been loaded in this worker. */
export function replaceActiveWalletEncryptedMnemonic(
  encryptedMnemonic: EncryptedBlobMessage,
): void {
  if (activeWalletSigningContext == null) return
  activeWalletSigningContext = {
    ...activeWalletSigningContext,
    encryptedMnemonic,
  }
}

export function clearActiveWalletSigningContextForTests(): void {
  activeWalletSigningContext = null
}

/**
 * Decrypts the cached mnemonic for one sign call. The local mnemonic string is cleared
 * when the call finishes.
 */
export async function withDecryptedSigningMnemonic<T>(
  decryptMnemonic: (encryptedMnemonic: EncryptedBlobMessage) => Promise<string>,
  run: (signingMaterial: DecryptedSigningMaterial) => Promise<T>,
): Promise<T> {
  const signingContext = activeWalletSigningContext
  if (signingContext == null) {
    throw new Error(NO_SIGNING_CONTEXT_MESSAGE)
  }
  let mnemonic = await decryptMnemonic(signingContext.encryptedMnemonic)
  try {
    return await run({
      mnemonic,
      addressType: signingContext.addressType,
      accountId: signingContext.accountId,
    })
  } finally {
    mnemonic = ''
    // The empty string is the last value of this binding, so the seed can be collected.
    void mnemonic
  }
}
