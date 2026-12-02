import type { Kysely } from 'kysely'
import { findFirstWalletIdWithSameMnemonic } from '@/db/encryption'
import type { Database } from '@/db/schema'
import { listEncryptedWalletMnemonics } from '@/db/wallet-persistence'

export type WalletWithSameMnemonic = {
  walletId: number
  name: string
}

/**
 * The stored mnemonic of an existing wallet could not be decrypted, so the duplicate check
 * cannot rule out that the imported phrase belongs to that wallet.
 */
export class StoredMnemonicUndecryptableError extends Error {
  readonly walletId: number
  readonly walletName: string | null

  constructor(walletId: number, walletName: string | null) {
    super(storedMnemonicUndecryptableMessage(walletId, walletName))
    this.name = 'StoredMnemonicUndecryptableError'
    this.walletId = walletId
    this.walletName = walletName
  }
}

function storedMnemonicUndecryptableMessage(walletId: number, walletName: string | null): string {
  if (walletName == null) {
    return `The stored seed phrase of wallet ${walletId} could not be read, and its name could not be read.`
  }
  return `The stored seed phrase of “${walletName}” could not be read.`
}

export function mnemonicAlreadyUsedErrorMessage(walletName: string): string {
  return `This seed phrase is already used by “${walletName}”.`
}

/**
 * Asks the encryption worker whether any stored mnemonic matches.
 * Rejects with {@link StoredMnemonicUndecryptableError} when a stored mnemonic cannot be
 * decrypted, so a broken row cannot hide a duplicate.
 */
export async function findWalletWithSameMnemonic(
  walletDb: Kysely<Database>,
  mnemonic: string,
): Promise<WalletWithSameMnemonic | null> {
  const encryptedMnemonics = await listEncryptedWalletMnemonics(walletDb)
  if (encryptedMnemonics.length === 0) return null

  const searchResult = await findFirstWalletIdWithSameMnemonic(mnemonic, encryptedMnemonics)
  switch (searchResult.outcome) {
    case 'notFound':
      return null
    case 'found': {
      const name = await loadWalletName(walletDb, searchResult.walletId)
      return { walletId: searchResult.walletId, name }
    }
    case 'undecryptable':
      throw new StoredMnemonicUndecryptableError(
        searchResult.walletId,
        await loadWalletNameForDamagedWallet(walletDb, searchResult.walletId),
      )
  }
}

async function loadWalletName(walletDb: Kysely<Database>, walletId: number): Promise<string> {
  const walletName = await readWalletName(walletDb, walletId)
  if (walletName == null) {
    throw new Error(`Wallet ${walletId} not found`)
  }
  return walletName
}

/**
 * The wallet is already damaged, so a missing or unreadable name must not hide that.
 * Returns null, and the caller reports the wallet id instead.
 */
async function loadWalletNameForDamagedWallet(
  walletDb: Kysely<Database>,
  walletId: number,
): Promise<string | null> {
  try {
    return await readWalletName(walletDb, walletId)
  } catch {
    return null
  }
}

async function readWalletName(
  walletDb: Kysely<Database>,
  walletId: number,
): Promise<string | null> {
  const walletRow = await walletDb
    .selectFrom('wallets')
    .select('name')
    .where('wallet_id', '=', walletId)
    .executeTakeFirst()
  const walletName = walletRow?.name.trim() ?? ''
  return walletName.length > 0 ? walletName : null
}
