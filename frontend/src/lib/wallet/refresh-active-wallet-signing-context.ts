import { getDatabase } from '@/db/database'
import { getWalletSecretsEncrypted } from '@/db/wallet-persistence'
import { replaceWalletSecretsSession } from '@/lib/wallet/wallet-secrets-session'
import { useCryptoStore } from '@/stores/cryptoStore'
import { useWalletStore } from '@/stores/walletStore'

/**
 * Swaps the session key, then points the crypto worker at the mnemonic ciphertext
 * written by the password change. Runs inside the wallet-secrets critical section.
 *
 * The re-encryption is already committed when this runs, so only a failed session swap
 * may fail the password change. A failed worker refresh leaves signing on the old
 * ciphertext until the next wallet load.
 */
export async function refreshActiveWalletSigningContextAfterPasswordChange(
  newPassword: string,
): Promise<void> {
  await replaceWalletSecretsSession(newPassword)
  try {
    await pointCryptoWorkerAtActiveWalletMnemonic()
  } catch (refreshError) {
    console.warn(
      'Could not refresh the signing context after the password change; signing needs a wallet reload',
      refreshError,
    )
  }
}

async function pointCryptoWorkerAtActiveWalletMnemonic(): Promise<void> {
  const activeWalletId = useWalletStore.getState().activeWalletId
  if (activeWalletId == null) return
  const encryptedSecrets = await getWalletSecretsEncrypted(getDatabase(), activeWalletId)
  await useCryptoStore.getState().setActiveWalletEncryptedMnemonic(encryptedSecrets.mnemonic)
}
