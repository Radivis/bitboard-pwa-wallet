import { getDatabase } from '@/db/database'
import { getWalletSecretsEncrypted } from '@/db/wallet-persistence'
import { replaceWalletSecretsSession } from '@/lib/wallet/wallet-secrets-session'
import { useCryptoStore } from '@/stores/cryptoStore'
import { useWalletStore } from '@/stores/walletStore'

/**
 * Swaps the session key, then points the crypto worker at the mnemonic ciphertext
 * written by the password change. Runs inside the wallet-secrets critical section.
 */
export async function refreshActiveWalletSigningContextAfterPasswordChange(
  newPassword: string,
): Promise<void> {
  await replaceWalletSecretsSession(newPassword)
  const activeWalletId = useWalletStore.getState().activeWalletId
  if (activeWalletId == null) return
  const encryptedSecrets = await getWalletSecretsEncrypted(getDatabase(), activeWalletId)
  await useCryptoStore.getState().setActiveWalletEncryptedMnemonic(encryptedSecrets.mnemonic)
}
