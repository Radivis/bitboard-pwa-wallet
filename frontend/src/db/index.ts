export { awaitInFlightWalletSecretsWrites } from './wallet-secrets-write-tracker'
export {
  getDatabase,
  ensureSchemaAndDataMigrated,
  destroyDatabase,
  checkDatabaseHealth,
  getInitialDatabaseHealth,
  isWalletDatabaseTeardownBlockedError,
  WalletDatabaseTeardownBlockedError,
} from './database'
export type { DatabaseHealthResult } from './database'
export { sqliteStorage } from './storage-adapter'
export {
  useWallets,
  useWallet,
  useAddWallet,
  useUpdateWallet,
  useDeleteWallet,
  useGuideCompletedAt,
  useCompleteGuide,
  useLibraryBookmarks,
  useSetArticleBookmark,
  usePendingBookmarkSlugs,
  useLibraryHistory,
  useWalletNoMnemonicBackupFlag,
} from './hooks'
export { walletKeys, libraryKeys, guideKeys } from './query-keys'
export { INTRODUCTION_GUIDE_ID, getGuideCompletedAt, completeGuide } from './guide-progress'
export { mapDbWalletToDomain } from './wallet-domain-mapper'
export type {
  Wallet,
  NewWallet,
  WalletUpdate,
  Setting,
  LibraryHistoryRow,
  NewLibraryHistoryRow,
  LibraryArticleRow,
  NewLibraryArticleRow,
  LibraryArticleUpdate,
} from './schema'
export {
  getBookmarkBySlug,
  getAllBookmarkSlugs,
  setArticleBookmark,
} from './library-articles'
export {
  recordLibraryHistoryAccess,
  listLibraryHistory,
  pruneLibraryHistory,
  LIBRARY_HISTORY_MAX_ROWS,
} from './library-history'
export {
  saveWalletSecrets,
  loadWalletSecrets,
  loadWalletSecretsPayload,
  deleteWalletSecrets,
  deleteWalletCompletely,
  getWalletSecretsEncrypted,
  getWalletSecretsEncryptedWithRevision,
  putSplitWalletSecretsEncrypted,
  putSplitWalletSecretsEncryptedIfRevisionMatches,
  updateWalletSecretsPayloadWithRetry,
  updateWalletSecretsEncryptedPayloadWithRetry,
  WALLET_SECRETS_CAS_MAX_RETRIES,
  persistNewWalletWithSecrets,
  listWalletIdsWithSecrets,
  reencryptAllWalletSecretsWithNewPassword,
} from './wallet-persistence'
export {
  setWalletNoMnemonicBackupFlag,
  clearWalletNoMnemonicBackupFlag,
  walletHasNoMnemonicBackupFlag,
} from './wallet-no-mnemonic-backup'
export {
  NEAR_ZERO_WRAPPER_PASSWORD,
  NEAR_ZERO_SETTINGS_KEY_ACTIVE,
  NEAR_ZERO_SETTINGS_KEY_WRAPPED,
  serializeEncryptedBlobForSettings,
  deserializeEncryptedBlobFromSettings,
  generateAndPersistNearZeroSession,
  tryLoadNearZeroSessionIntoMemory,
  clearNearZeroSecuritySettings,
  isNearZeroSecurityConfiguredInDb,
  syncNearZeroSecurityActiveFlagFromDb,
  upgradeNearZeroToUserPassword,
} from './near-zero-security'
export type {
  WalletSecrets,
  WalletSecretsPayload,
  DescriptorWalletData,
  EncryptedWalletSecretsBlob,
  SplitWalletSecretsEncryptedBlobs,
  SplitWalletSecretsEncryptedWithRevision,
} from './wallet-persistence'
export {
  getLabDatabase,
  ensureLabMigrated,
  destroyLabDatabase,
  LabDatabaseTeardownBlockedError,
  isLabDatabaseTeardownBlockedError,
} from './lab-database'
export type { Block, Utxo, LabAddress } from './lab-schema'
