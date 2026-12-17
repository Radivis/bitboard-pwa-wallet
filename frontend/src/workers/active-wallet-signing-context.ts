import type { AddressType } from '@/lib/wallet/wallet-domain-types'
import {
  rethrowWasmCryptoErrorForComlink,
  WASM_CRYPTO_ERROR_CODE_NO_SIGNING_CONTEXT,
} from '@/lib/shared/wasm-crypto-error'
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

/** Decrypts the cached mnemonic for one sign call. */
export async function withDecryptedSigningMnemonic<T>(
  decryptMnemonic: (encryptedMnemonic: EncryptedBlobMessage) => Promise<string>,
  run: (signingMaterial: DecryptedSigningMaterial) => Promise<T>,
): Promise<T> {
  const signingContext = activeWalletSigningContext
  if (signingContext == null) {
    rethrowWasmCryptoErrorForComlink({
      code: WASM_CRYPTO_ERROR_CODE_NO_SIGNING_CONTEXT,
      message: NO_SIGNING_CONTEXT_MESSAGE,
    })
  }
  const mnemonic = await decryptMnemonic(signingContext.encryptedMnemonic)
  return run({
    mnemonic,
    addressType: signingContext.addressType,
    accountId: signingContext.accountId,
  })
}
