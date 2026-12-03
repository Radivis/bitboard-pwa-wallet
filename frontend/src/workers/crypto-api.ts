import type { EncryptedBlob } from '@/lib/shared/encrypted-blob-types';
import type { HistoricalSignetOnchainChain } from '@/lib/wallet/historical-signet-onchain-chain';
import type {
  AddressType,
  BitcoinNetwork,
  BalanceInfo,
  CreateWalletResult,
  DescriptorPair,
  DescriptorWalletData,
  NodeInfo,
  SyncResult,
  TransactionDetails,
} from './crypto-types';

/** External-chain receive count and trailing unused gap from the loaded wallet. */
export interface ExternalReceiveGap {
  revealed: boolean;
  index: number;
  receiveCount: number;
  gap: number;
}

/** Result of resolveDescriptorWallet: descriptor data and optional new ciphertext(s) to store. */
export interface ResolveDescriptorWalletResult {
  descriptorWalletData: DescriptorWalletData;
  encryptedPayloadToStore: EncryptedBlobForDb | null;
  encryptedMnemonicToStore: EncryptedBlobForDb | null;
}

/** Encrypted blob as stored in DB (transferable from worker to main). */
export type EncryptedBlobForDb = EncryptedBlob;

export interface DeriveDescriptorsParams {
  mnemonic: string;
  network: BitcoinNetwork;
  addressType: AddressType;
  accountId: number;
}

export interface CreateWalletParams {
  mnemonic: string;
  network: BitcoinNetwork;
  addressType: AddressType;
  accountId: number;
}

export interface LoadWalletParams {
  externalDescriptor: string;
  internalDescriptor: string;
  network: BitcoinNetwork;
  changesetJson: string;
  useEmptyChain: boolean;
  /** Mnemonic ciphertext. The worker decrypts it only when a sign call needs the seed. */
  encryptedMnemonic: EncryptedBlobForDb;
  addressType: AddressType;
  accountId: number;
}

export interface OpenWalletSessionParams {
  externalDescriptor: string;
  internalDescriptor: string;
  network: BitcoinNetwork;
  changesetJson: string;
  useEmptyChain: boolean;
}

/** Ephemeral WASM wallet session; does not use the global active wallet slot. */
export interface WalletSessionHandle {
  getBalance(): Promise<BalanceInfo>;
  exportChangeset(): Promise<string>;
  free(): void;
}

/** BDK total for mainnet descriptor rows. `unverifiable` means a persisted changeset was rejected. */
export interface MainnetOnChainBalanceFromPayload {
  totalSats: number;
  unverifiable: boolean;
}

export interface SumMainnetOnChainBalanceFromEncryptedPayloadParams {
  encryptedPayload: EncryptedBlobForDb;
}

export interface ChangesetWithSyntheticConfirmedReceiveParams {
  externalDescriptor: string;
  internalDescriptor: string;
  network: BitcoinNetwork;
  changesetJson: string;
  amountSats: number;
}

export interface BuildAndSignLabTransactionParams {
  utxosJson: string;
  toAddress: string;
  amountSats: number;
  feeRateSatPerVb: number;
  changeAddress: string;
  /** When true, increase payment to change-free max if that path exists. */
  applyChangeFreeBump?: boolean;
}

/** Unsigned lab PSBT for preview (before signing). */
export interface DraftLabPsbtTransactionParams {
  utxosJson: string;
  toAddress: string;
  amountSats: number;
  feeRateSatPerVb: number;
  changeAddress: string;
  /** When true, draft the change-free max payment path if available. */
  applyChangeFreeBump?: boolean;
}

/** Input coin selected for a send, shown on the review step. */
export interface ReviewInputUtxo {
  address: string;
  amountSats: number;
  txid: string;
  vout: number;
}

/** Outpoint identifying a wallet UTXO for manual coin control. */
export interface UtxoOutpoint {
  txid: string;
  vout: number;
}

/** Wallet-owned unspent output row from `list_wallet_utxos`. */
export interface WalletUtxoRow extends ReviewInputUtxo {
  isConfirmed: boolean;
  keychain: 'external' | 'internal';
}

export interface DraftLabPsbtTransactionResult {
  psbtBase64: string;
  finalAmountSats: number;
  originalAmountSats: number;
  isRaisedToMinDust: boolean;
  isChangeFreeBumpAvailable: boolean;
  changeFreeMaxSats: number;
  feeSats: number;
  changeSats: number;
  totalInputSats: number;
  inputUtxos: ReviewInputUtxo[];
}

/** Ephemeral lab-entity wallet draft (does not use the active user wallet). */
export interface LabEntityDraftPsbtTransactionParams {
  mnemonic: string;
  changesetJson: string;
  network: string;
  addressType: AddressType;
  accountId: number;
  utxosJson: string;
  toAddress: string;
  amountSats: number;
  feeRateSatPerVb: number;
}

/** Ephemeral lab-entity wallet signing (does not use the active user wallet). */
export interface LabEntityBuildAndSignTransactionParams
  extends LabEntityDraftPsbtTransactionParams {
  /** When true, increase payment to change-free max if that path exists. */
  applyChangeFreeBump?: boolean;
}

export interface BuildTransactionParams {
  toAddress: string;
  amountSats: number;
  feeRateSatPerVb: number;
  network: BitcoinNetwork;
}

export interface PrepareOnchainSendParams extends BuildTransactionParams {
  /** First prepare uses false; second call after user chooses change-free bump uses true. */
  applyChangeFreeBump?: boolean;
  /** When set, BDK uses only these inputs (`manually_selected_only`). */
  selectedOutpoints?: UtxoOutpoint[];
}

/** `prepare_onchain_send_transaction` (mapped from WASM in the worker). */
export type SignP2aCpfpChildParams = {
  parentTxHex: string
  effectiveFeeRateSatPerVb: number
}

export interface SignedFundingPsbt {
  psbtBase64: string;
  rawTxHex: string;
  txid: string;
}

export interface PrepareOnchainSendResult {
  psbtBase64: string;
  finalAmountSats: number;
  originalAmountSats: number;
  isRaisedToMinDust: boolean;
  isBumpedChangeFree: boolean;
  isChangeFreeBumpAvailable: boolean;
  changeFreeMaxSats: number;
  feeSats: number;
  changeSats: number;
  totalInputSats: number;
  inputUtxos: ReviewInputUtxo[];
}

/** Lab build+sign with dust UX (mapped from WASM in the worker). */
export interface BuildAndSignLabTransactionResult {
  signedTxHex: string;
  feeSats: number;
  hasChange: boolean;
  finalAmountSats: number;
  originalAmountSats: number;
  isRaisedToMinDust: boolean;
  isBumpedChangeFree: boolean;
  isChangeFreeBumpAvailable: boolean;
  changeFreeMaxSats: number;
}

export interface ResolveDescriptorWalletParams {
  /** Payload ciphertext (WalletSecretsPayload JSON). */
  encryptedPayload: EncryptedBlobForDb;
  encryptedMnemonic: EncryptedBlobForDb;
  targetNetwork: BitcoinNetwork;
  targetAddressType: AddressType;
  targetAccountId: number;
}

export interface UpdateDescriptorWalletChangesetParams {
  /** WalletSecretsPayload ciphertext only (after split migration). */
  encryptedPayload: EncryptedBlobForDb;
  network: BitcoinNetwork;
  addressType: AddressType;
  accountId: number;
  changesetJson: string;
  markFullScanDone?: boolean;
  lastSuccessfulEsploraSyncAt?: string;
}

/** Public bumper row fields that session hydrate needs. The rest of the payload stays in the worker. */
export interface BumperSegwit0RowView {
  externalDescriptor: string;
  changeSet: string;
  fullScanDone: boolean;
}

export interface PatchLastSuccessfulEsploraSyncAtParams {
  encryptedPayload: EncryptedBlobForDb;
  network: BitcoinNetwork;
  addressType: AddressType;
  accountId: number;
  syncedAtIso: string;
}

export interface EnsureBumperSegwit0RowParams {
  encryptedPayload: EncryptedBlobForDb;
  encryptedMnemonic: EncryptedBlobForDb;
  network: BitcoinNetwork;
}

export interface PersistBumperSegwit0SidecarParams {
  encryptedPayload: EncryptedBlobForDb;
  network: BitcoinNetwork;
  changesetJson: string;
  markFullScanDone: boolean;
  lastSuccessfulEsploraSyncAt?: string;
}

/** Ciphertext plus the facts the crypto worker needs to migrate one payload. */
export interface MigrateWalletSecretsPayloadParams {
  encryptedPayload: EncryptedBlobForDb;
  historicalSignetOnchainChain: HistoricalSignetOnchainChain;
  pendingMigrationNames: readonly string[];
}

export interface BumperSegwit0PatchResult {
  encryptedPayloadToStore: EncryptedBlobForDb | null;
  bumperRow: BumperSegwit0RowView;
}

/** Locates one descriptor wallet inside a WalletSecretsPayload ciphertext. */
export interface EncryptedDescriptorWalletLookupParams {
  /** WalletSecretsPayload ciphertext only (after split migration). */
  encryptedPayload: EncryptedBlobForDb;
  network: BitcoinNetwork;
  addressType: AddressType;
  accountId: number;
}

export type ReadLastSuccessfulEsploraSyncAtParams = EncryptedDescriptorWalletLookupParams;

export type ReadExternalPublicDescriptorParams = EncryptedDescriptorWalletLookupParams;

export interface CreateWalletAndEncryptSecretsParams {
  network: BitcoinNetwork;
  addressType: AddressType;
  accountId: number;
  wordCount: 12 | 24;
}

export interface ImportWalletAndEncryptSecretsParams {
  mnemonic: string;
  network: BitcoinNetwork;
  addressType: AddressType;
  accountId: number;
}

export interface CryptoService {
  /** Sets the port for worker-to-worker secrets channel. Call once from main thread before using resolveDescriptorWallet/updateDescriptorWalletChangeset. */
  setSecretsPort(port: MessagePort): Promise<void>;

  /** Lightweight health check -- resolves `true` if WASM is loaded. */
  ping(): Promise<boolean>;

  generateMnemonic(wordCount: 12 | 24): Promise<string>;
  validateMnemonic(mnemonic: string): Promise<boolean>;
  deriveDescriptors(params: DeriveDescriptorsParams): Promise<DescriptorPair>;

  createWallet(params: CreateWalletParams): Promise<CreateWalletResult>;

  loadWallet(params: LoadWalletParams): Promise<boolean>;

  openWalletSession(params: OpenWalletSessionParams): Promise<WalletSessionHandle>;

  /**
   * Sums BDK total sats for every mainnet descriptor wallet in the payload.
   * Decrypt and session open stay in this worker. The page receives only the total,
   * or `unverifiable` when a persisted changeset is rejected.
   */
  sumMainnetOnChainBalanceFromEncryptedPayload(
    params: SumMainnetOnChainBalanceFromEncryptedPayloadParams,
  ): Promise<MainnetOnChainBalanceFromPayload>;

  /**
   * Local confirmed credit on one descriptor wallet. Does not broadcast.
   * Dev builds only. The returned changeset is what to persist.
   */
  changesetWithSyntheticConfirmedReceive(
    params: ChangesetWithSyntheticConfirmedReceiveParams,
  ): Promise<string>;

  getNewAddress(): Promise<string>;
  getCurrentAddress(): Promise<string>;
  /** Canonical external receive count and trailing unused gap. Does not reveal. */
  getExternalReceiveGap(): Promise<ExternalReceiveGap>;
  /** Build and sign a lab transaction using BDK add_foreign_utxo. */
  buildAndSignLabTransaction(
    params: BuildAndSignLabTransactionParams,
  ): Promise<BuildAndSignLabTransactionResult>;
  /** Unsigned lab PSBT draft (dust / change-free metadata) before signing. */
  draftLabPsbtTransaction(
    params: DraftLabPsbtTransactionParams,
  ): Promise<DraftLabPsbtTransactionResult>;
  /** First internal address for lab change outputs. */
  getLabChangeAddress(): Promise<string>;

  /** Unsigned lab PSBT draft for a lab entity (dust / change-free metadata). */
  labEntityDraftPsbtTransaction(
    params: LabEntityDraftPsbtTransactionParams,
  ): Promise<DraftLabPsbtTransactionResult>;

  /** Build and sign a lab mempool tx for a simulated lab entity (BDK + foreign UTXOs). */
  labEntityBuildAndSignTransaction(
    params: LabEntityBuildAndSignTransactionParams,
  ): Promise<unknown>;
  getBalance(): Promise<BalanceInfo>;
  /** Height of the newest block the active wallet has synced. */
  getLocalChainTipHeight(): Promise<number>;
  exportChangeset(): Promise<string>;

  syncWallet(esploraUrl: string): Promise<SyncResult>;
  fullScanWallet(esploraUrl: string, stopGap: number): Promise<SyncResult>;

  buildTransaction(params: BuildTransactionParams): Promise<string>;

  /**
   * Checksum, network, and standard-type check used by the signer.
   * The send form calls this for legacy base58. Segwit is checked on the page.
   */
  bitcoinAddressIsValid(address: string, network: BitcoinNetwork): Promise<boolean>;

  prepareOnchainSendTransaction(
    params: PrepareOnchainSendParams,
  ): Promise<PrepareOnchainSendResult>;

  listWalletUtxos(): Promise<WalletUtxoRow[]>;

  signAndExtractTransaction(psbtBase64: string): Promise<string>;

  /** Signs a BIP-431 Pay-to-Anchor child from confirmed on-chain coins. Does not broadcast it. */
  signP2aCpfpChild(params: SignP2aCpfpChildParams): Promise<string>;

  /** Signs a PSBT without broadcasting or inserting it into the wallet. */
  signFundingPsbt(psbtBase64: string): Promise<SignedFundingPsbt>;

  /** Marks a Bark funding transaction unconfirmed after Bark has accepted the board. */
  applyUnconfirmedFundingTx(
    rawTxHex: string,
    lastSeenUnixSeconds: number,
  ): Promise<void>;

  broadcastTransaction(
    rawTxHex: string,
    esploraUrl: string
  ): Promise<string>;

  getTransactionList(): Promise<TransactionDetails[]>;

  /**
   * Resolve (find or create) a descriptor wallet using encrypted secrets.
   * Decrypt and encrypt happen via the secrets port; mnemonic never leaves the worker.
   */
  resolveDescriptorWallet(
    params: ResolveDescriptorWalletParams,
  ): Promise<ResolveDescriptorWalletResult>;

  /**
   * Create a missing descriptor-wallet row without replacing ACTIVE_WALLET.
   * Same result shape as resolveDescriptorWallet.
   */
  createDescriptorWalletRowIfMissing(
    params: ResolveDescriptorWalletParams,
  ): Promise<ResolveDescriptorWalletResult>;

  /**
   * Update the changeset for one descriptor wallet in encrypted secrets.
   * Returns the new encrypted blob to store.
   * When markFullScanDone is true, sets that descriptor wallet's fullScanDone flag.
   */
  updateDescriptorWalletChangeset(
    params: UpdateDescriptorWalletChangesetParams,
  ): Promise<EncryptedBlobForDb>;

  /**
   * Sets `lastSuccessfulEsploraSyncAt` on one descriptor wallet.
   * Returns the new payload ciphertext. Throws when that row is missing.
   */
  patchLastSuccessfulEsploraSyncAt(
    params: PatchLastSuccessfulEsploraSyncAtParams,
  ): Promise<EncryptedBlobForDb>;

  /**
   * Finds or creates the SegWit v0 bumper row without replacing ACTIVE_WALLET.
   * Returns the public descriptor plus the changeset and full-scan flag.
   * `encryptedPayloadToStore` is null when the row already exists.
   */
  ensureBumperSegwit0Row(
    params: EnsureBumperSegwit0RowParams,
  ): Promise<BumperSegwit0PatchResult>;

  /**
   * Writes a newer SegWit v0 sidecar export inside the payload ciphertext.
   * Returns the next payload ciphertext, or null when the export is not newer.
   * The row stays in the worker.
   */
  persistBumperSegwit0Sidecar(
    params: PersistBumperSegwit0SidecarParams,
  ): Promise<EncryptedBlobForDb | null>;

  /**
   * Decrypts the payload, runs the named wallet data migrations in registry order,
   * and returns the next ciphertext. The payload JSON stays in this worker.
   * Re-encrypts even when the JSON is unchanged.
   */
  migrateWalletSecretsPayload(
    params: MigrateWalletSecretsPayloadParams,
  ): Promise<EncryptedBlobForDb>;

  /**
   * Read `lastSuccessfulEsploraSyncAt` for one descriptor wallet from encrypted payload.
   * Decrypt happens in the worker; only the ISO timestamp (or undefined) is returned.
   */
  readLastSuccessfulEsploraSyncAtForDescriptorWallet(
    params: ReadLastSuccessfulEsploraSyncAtParams,
  ): Promise<string | undefined>;

  /**
   * Public external descriptor (xpub with key origin) for one descriptor wallet.
   * Decrypt happens in the worker. Stored descriptors are public after the payload migration;
   * the conversion is a no-op on a public input.
   */
  readExternalPublicDescriptorForDescriptorWallet(
    params: ReadExternalPublicDescriptorParams,
  ): Promise<string | undefined>;

  /** Public form of one descriptor string. Does not use the secrets channel. */
  toPublicDescriptor(descriptor: string): Promise<string>;

  /**
   * Replaces the cached mnemonic ciphertext after a password change.
   * Address type and account id stay as they were at load.
   */
  setActiveWalletEncryptedMnemonic(encryptedMnemonic: EncryptedBlobForDb): Promise<void>;

  /**
   * Create wallet (generate mnemonic, create in WASM, encrypt secrets).
   * Returns encrypted blob, wallet result, and mnemonic for one-time backup display.
   */
  createWalletAndEncryptSecrets(
    params: CreateWalletAndEncryptSecretsParams,
  ): Promise<{
    encryptedPayload: EncryptedBlobForDb;
    encryptedMnemonic: EncryptedBlobForDb;
    walletResult: CreateWalletResult;
    mnemonicForBackup: string;
  }>;

  /**
   * Import wallet (create in WASM from mnemonic, encrypt secrets).
   * Mnemonic is passed in and not retained; returns split ciphertexts and wallet result.
   */
  importWalletAndEncryptSecrets(
    params: ImportWalletAndEncryptSecretsParams,
  ): Promise<{
    encryptedPayload: EncryptedBlobForDb;
    encryptedMnemonic: EncryptedBlobForDb;
    walletResult: CreateWalletResult;
  }>;

  /** Generate a Lightning node ID from a 32-byte seed using LDK KeysManager. */
  generateNodeId(seed: Uint8Array): Promise<NodeInfo>;
}
