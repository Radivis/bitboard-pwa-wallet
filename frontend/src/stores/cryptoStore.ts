import { create } from 'zustand';
import {
  getCryptoWorker,
  terminateCryptoWorker,
  onWorkerHealthChange,
  type WorkerHealthStatus,
} from '@/workers/crypto-factory';
import { removeLightningConnectionsHydrationQueries } from '@/lib/lightning/lightning-connections-hydration';
import { removeOnchainDashboardQueries } from '@/lib/wallet/onchain-dashboard-sync';
import { useWalletStore } from '@/stores/walletStore';
import { useLightningStore } from '@/stores/lightningStore';
import { clearAutoLockTimer, clearLegacySessionState } from '@/stores/sessionStore';
import { awaitArkadeSyncQuiescence } from '@/lib/wallet/lifecycle/arkade-sync-lifecycle-orchestrator';
import { closeArkadeSession } from '@/lib/arkade/arkade-session-service';
import { closeBarkSession } from '@/lib/bark/bark-session-service';
import { endWalletSecretsSessionReliably } from '@/lib/wallet/wallet-secrets-session';
import { getArkadeWorkerIfExists } from '@/workers/arkade-factory';
import { awaitLightningPaymentQuiescence } from '@/lib/lightning/lightning-rpc-inflight';
import { terminateLightningWorker } from '@/workers/lightning/factory';
import { resetSecretsChannel } from '@/workers/secrets-channel';
import { awaitInFlightWalletSecretsWrites } from '@/db/wallet-secrets-write-tracker';
import { navigateToStartIfOnWalletRoute } from '@/lib/shared/app-router';
import { asBadLocalChainStateError } from '@/lib/shared/bad-local-chain-state-error';
import { errorMessage } from '@/lib/shared/utils';
import type { Remote } from 'comlink';
import type {
  CryptoService,
  BuildAndSignLabTransactionParams,
  BuildAndSignLabTransactionResult,
  BuildTransactionParams,
  CreateWalletAndEncryptSecretsParams,
  CreateWalletParams,
  DeriveDescriptorsParams,
  DraftLabPsbtTransactionParams,
  DraftLabPsbtTransactionResult,
  EncryptedBlobForDb,
  ExternalReceiveGap,
  ImportWalletAndEncryptSecretsParams,
  LoadWalletParams,
  OpenWalletSessionParams,
  MainnetOnChainBalanceFromPayload,
  SumMainnetOnChainBalanceFromEncryptedPayloadParams,
  ChangesetWithSyntheticConfirmedReceiveParams,
  PrepareOnchainSendParams,
  PrepareOnchainSendResult,
  ResolveDescriptorWalletParams,
  ResolveDescriptorWalletResult,
  ReadLastSuccessfulEsploraSyncAtParams,
  ReadExternalPublicDescriptorParams,
  UpdateDescriptorWalletChangesetParams,
  PatchLastSuccessfulEsploraSyncAtParams,
  EnsureBumperSegwit0RowParams,
  PersistBumperSegwit0SidecarParams,
  MigrateWalletSecretsPayloadParams,
  BumperSegwit0PatchResult,
  WalletSessionHandle,
  WalletUtxoRow,
} from '@/workers/crypto-api';
import type {
  BalanceInfo,
  CreateWalletResult,
  DescriptorPair,
  NodeInfo,
  SyncResult,
  TransactionDetails,
} from '@/workers/crypto-types';

interface CryptoState {
  _worker: Remote<CryptoService> | null;
  error: string | null;
  workerHealth: WorkerHealthStatus;
  workerError: string | null;

  _getWorker: () => Remote<CryptoService>;

  generateMnemonic: (wordCount: 12 | 24) => Promise<string>;
  validateMnemonic: (mnemonic: string) => Promise<boolean>;
  deriveDescriptors: (params: DeriveDescriptorsParams) => Promise<DescriptorPair>;

  createWallet: (params: CreateWalletParams) => Promise<CreateWalletResult>;

  loadWallet: (params: LoadWalletParams) => Promise<boolean>;

  openWalletSession: (params: OpenWalletSessionParams) => Promise<WalletSessionHandle>;

  sumMainnetOnChainBalanceFromEncryptedPayload: (
    params: SumMainnetOnChainBalanceFromEncryptedPayloadParams,
  ) => Promise<MainnetOnChainBalanceFromPayload>;

  changesetWithSyntheticConfirmedReceive: (
    params: ChangesetWithSyntheticConfirmedReceiveParams,
  ) => Promise<string>;

  getNewAddress: () => Promise<string>;
  getCurrentAddress: () => Promise<string>;
  getExternalReceiveGap: () => Promise<ExternalReceiveGap>;
  buildAndSignLabTransaction: (
    params: BuildAndSignLabTransactionParams,
  ) => Promise<BuildAndSignLabTransactionResult>;
  draftLabPsbtTransaction: (
    params: DraftLabPsbtTransactionParams,
  ) => Promise<DraftLabPsbtTransactionResult>;

  prepareOnchainSendTransaction: (
    params: PrepareOnchainSendParams,
  ) => Promise<PrepareOnchainSendResult>;
  listWalletUtxos: () => Promise<WalletUtxoRow[]>;
  getLabChangeAddress: () => Promise<string>;
  getBalance: () => Promise<BalanceInfo>;
  exportChangeset: () => Promise<string>;

  syncWallet: (esploraUrl: string) => Promise<SyncResult>;
  fullScanWallet: (esploraUrl: string, stopGap: number) => Promise<SyncResult>;

  buildTransaction: (params: BuildTransactionParams) => Promise<string>;

  signAndExtractTransaction: (psbtBase64: string) => Promise<string>;

  signFundingPsbt: (psbtBase64: string) => Promise<import('@/workers/crypto-api').SignedFundingPsbt>;

  applyUnconfirmedFundingTx: (
    rawTxHex: string,
    lastSeenUnixSeconds: number,
  ) => Promise<void>;

  broadcastTransaction: (
    rawTxHex: string,
    esploraUrl: string
  ) => Promise<string>;

  getTransactionList: () => Promise<TransactionDetails[]>;

  resolveDescriptorWallet: (
    params: ResolveDescriptorWalletParams,
  ) => Promise<ResolveDescriptorWalletResult>;

  createDescriptorWalletRowIfMissing: (
    params: ResolveDescriptorWalletParams,
  ) => Promise<ResolveDescriptorWalletResult>;

  updateDescriptorWalletChangeset: (
    params: UpdateDescriptorWalletChangesetParams,
  ) => Promise<EncryptedBlobForDb>;

  patchLastSuccessfulEsploraSyncAt: (
    params: PatchLastSuccessfulEsploraSyncAtParams,
  ) => Promise<EncryptedBlobForDb>;

  ensureBumperSegwit0Row: (
    params: EnsureBumperSegwit0RowParams,
  ) => Promise<BumperSegwit0PatchResult>;

  persistBumperSegwit0Sidecar: (
    params: PersistBumperSegwit0SidecarParams,
  ) => Promise<EncryptedBlobForDb | null>;

  migrateWalletSecretsPayload: (
    params: MigrateWalletSecretsPayloadParams,
  ) => Promise<EncryptedBlobForDb>;

  readLastSuccessfulEsploraSyncAtForDescriptorWallet: (
    params: ReadLastSuccessfulEsploraSyncAtParams,
  ) => Promise<string | undefined>;

  readExternalPublicDescriptorForDescriptorWallet: (
    params: ReadExternalPublicDescriptorParams,
  ) => Promise<string | undefined>;

  toPublicDescriptor: (descriptor: string) => Promise<string>;

  setActiveWalletEncryptedMnemonic: (encryptedMnemonic: EncryptedBlobForDb) => Promise<void>;

  createWalletAndEncryptSecrets: (
    params: CreateWalletAndEncryptSecretsParams,
  ) => Promise<{
    encryptedPayload: EncryptedBlobForDb;
    encryptedMnemonic: EncryptedBlobForDb;
    walletResult: CreateWalletResult;
    mnemonicForBackup: string;
  }>;

  importWalletAndEncryptSecrets: (
    params: ImportWalletAndEncryptSecretsParams,
  ) => Promise<{
    encryptedPayload: EncryptedBlobForDb;
    encryptedMnemonic: EncryptedBlobForDb;
    walletResult: CreateWalletResult;
  }>;

  generateNodeId: (seed: Uint8Array) => Promise<NodeInfo>;

  lockAndPurgeSensitiveRuntimeState: () => Promise<void>;
  terminateWorker: () => void;
}

export const useCryptoStore = create<CryptoState>((set, get) => {
  const withErrorHandling = async <T,>(
    workerCall: (worker: Remote<CryptoService>) => Promise<T>
  ): Promise<T> => {
    const worker = get()._getWorker();
    try {
      set({ error: null });
      return await workerCall(worker);
    } catch (err) {
      set({ error: errorMessage(err) });
      throw err;
    }
  };

  const invokeEsploraSyncOperation = async <T,>(
    operation: (worker: Remote<CryptoService>) => Promise<T>
  ): Promise<T> => {
    const worker = get()._getWorker();
    try {
      set({ error: null });
      return await operation(worker);
    } catch (err) {
      const badLocalChainStateError = asBadLocalChainStateError(err);
      if (badLocalChainStateError) {
        set({ error: badLocalChainStateError.message });
        throw badLocalChainStateError;
      }
      const errorMsg = err instanceof Error ? err.message : String(err);
      set({ error: errorMsg });
      throw err;
    }
  };

  return {
    _worker: null,
    error: null,
    workerHealth: 'initializing',
    workerError: null,

    _getWorker: () => {
      // A failed attach is retried with a new proxy, so always ask the factory.
      const worker = getCryptoWorker();
      const cachedWorker = get()._worker;
      if (cachedWorker === worker) return worker;
      set({ _worker: worker });

      if (!cachedWorker) {
        onWorkerHealthChange((status, error) => {
          set({ workerHealth: status, workerError: error });
        });
      }
      return worker;
    },

    generateMnemonic: (wordCount) =>
      withErrorHandling((worker) => worker.generateMnemonic(wordCount)),

    validateMnemonic: (mnemonic) =>
      withErrorHandling((worker) => worker.validateMnemonic(mnemonic)),

    deriveDescriptors: (params) =>
      withErrorHandling((worker) => worker.deriveDescriptors(params)),

    createWallet: (params) =>
      withErrorHandling((worker) => worker.createWallet(params)),

    loadWallet: (params) =>
      withErrorHandling((worker) => worker.loadWallet(params)),

    openWalletSession: (params) =>
      withErrorHandling((worker) => worker.openWalletSession(params)),

    sumMainnetOnChainBalanceFromEncryptedPayload: (params) =>
      withErrorHandling((worker) =>
        worker.sumMainnetOnChainBalanceFromEncryptedPayload(params),
      ),

    changesetWithSyntheticConfirmedReceive: (params) =>
      withErrorHandling((worker) => worker.changesetWithSyntheticConfirmedReceive(params)),

    getNewAddress: () =>
      withErrorHandling((worker) => worker.getNewAddress()),

    getCurrentAddress: () =>
      withErrorHandling((worker) => worker.getCurrentAddress()),

    getExternalReceiveGap: () =>
      withErrorHandling((worker) => worker.getExternalReceiveGap()),

    buildAndSignLabTransaction: (params) =>
      withErrorHandling((worker) => worker.buildAndSignLabTransaction(params)),

    draftLabPsbtTransaction: (params) =>
      withErrorHandling((worker) => worker.draftLabPsbtTransaction(params)),

    prepareOnchainSendTransaction: (params) =>
      withErrorHandling((worker) => worker.prepareOnchainSendTransaction(params)),

    listWalletUtxos: () =>
      withErrorHandling((worker) => worker.listWalletUtxos()),

    getLabChangeAddress: () =>
      withErrorHandling((worker) => worker.getLabChangeAddress()),

    getBalance: () =>
      withErrorHandling((worker) => worker.getBalance()),

    exportChangeset: () =>
      withErrorHandling((worker) => worker.exportChangeset()),

    syncWallet: async (esploraUrl) =>
      invokeEsploraSyncOperation((worker) => worker.syncWallet(esploraUrl)),

    fullScanWallet: async (esploraUrl, stopGap) =>
      invokeEsploraSyncOperation((worker) =>
        worker.fullScanWallet(esploraUrl, stopGap),
      ),

    buildTransaction: (params) =>
      withErrorHandling((worker) => worker.buildTransaction(params)),

    signAndExtractTransaction: (psbtBase64) =>
      withErrorHandling((worker) => worker.signAndExtractTransaction(psbtBase64)),

    signFundingPsbt: (psbtBase64) =>
      withErrorHandling((worker) => worker.signFundingPsbt(psbtBase64)),

    applyUnconfirmedFundingTx: (rawTxHex, lastSeenUnixSeconds) =>
      withErrorHandling((worker) =>
        worker.applyUnconfirmedFundingTx(rawTxHex, lastSeenUnixSeconds),
      ),

    broadcastTransaction: (rawTxHex, esploraUrl) =>
      withErrorHandling((worker) => worker.broadcastTransaction(rawTxHex, esploraUrl)),

    getTransactionList: () =>
      withErrorHandling((worker) => worker.getTransactionList()),

    resolveDescriptorWallet: (params) =>
      withErrorHandling((worker) => worker.resolveDescriptorWallet(params)),

    createDescriptorWalletRowIfMissing: (params) =>
      withErrorHandling((worker) => worker.createDescriptorWalletRowIfMissing(params)),

    updateDescriptorWalletChangeset: (params) =>
      withErrorHandling((worker) => worker.updateDescriptorWalletChangeset(params)),

    patchLastSuccessfulEsploraSyncAt: (params) =>
      withErrorHandling((worker) => worker.patchLastSuccessfulEsploraSyncAt(params)),

    ensureBumperSegwit0Row: (params) =>
      withErrorHandling((worker) => worker.ensureBumperSegwit0Row(params)),

    persistBumperSegwit0Sidecar: (params) =>
      withErrorHandling((worker) => worker.persistBumperSegwit0Sidecar(params)),

    migrateWalletSecretsPayload: (params) =>
      withErrorHandling((worker) => worker.migrateWalletSecretsPayload(params)),

    readLastSuccessfulEsploraSyncAtForDescriptorWallet: (params) =>
      withErrorHandling((worker) =>
        worker.readLastSuccessfulEsploraSyncAtForDescriptorWallet(params),
      ),

    readExternalPublicDescriptorForDescriptorWallet: (params) =>
      withErrorHandling((worker) =>
        worker.readExternalPublicDescriptorForDescriptorWallet(params),
      ),

    toPublicDescriptor: (descriptor) =>
      withErrorHandling((worker) => worker.toPublicDescriptor(descriptor)),

    setActiveWalletEncryptedMnemonic: (encryptedMnemonic) =>
      withErrorHandling((worker) => worker.setActiveWalletEncryptedMnemonic(encryptedMnemonic)),

    createWalletAndEncryptSecrets: (params) =>
      withErrorHandling((worker) => worker.createWalletAndEncryptSecrets(params)),

    importWalletAndEncryptSecrets: (params) =>
      withErrorHandling((worker) => worker.importWalletAndEncryptSecrets(params)),

    generateNodeId: (seed) =>
      withErrorHandling((worker) => worker.generateNodeId(seed)),

    lockAndPurgeSensitiveRuntimeState: async () => {
      // Prefer `orchestrateLock()` from lock-lifecycle-orchestrator for user-facing lock paths.
      clearAutoLockTimer();
      await awaitArkadeSyncQuiescence();
      const arkadeWorker = getArkadeWorkerIfExists();
      if (arkadeWorker != null) {
        try {
          await arkadeWorker.flushSdkPersistence();
        } catch {
          // Best-effort flush; lock/purge must still complete even when no Arkade session is active.
        }
      }
      await awaitInFlightWalletSecretsWrites();
      navigateToStartIfOnWalletRoute();
      useWalletStore.getState().lockWallet();
      useLightningStore.getState().purgeLightningConnectionsFromMemory();
      removeLightningConnectionsHydrationQueries();
      removeOnchainDashboardQueries();
      const closeSessionsPromise = Promise.allSettled([
        closeArkadeSession(),
        closeBarkSession(),
      ]);

      try {
        const [arkadeResult, barkResult] = await closeSessionsPromise;
        if (arkadeResult.status === 'rejected' && barkResult.status === 'rejected') {
          throw new AggregateError(
            [arkadeResult.reason, barkResult.reason],
            'Failed to close wallet sessions',
          );
        }
        if (arkadeResult.status === 'rejected') {
          throw arkadeResult.reason;
        }
        if (barkResult.status === 'rejected') {
          throw barkResult.reason;
        }
      } finally {
        // Lock must drop the crypto worker and clear runtime secrets even if session teardown rejects.
        // An in-flight NWC pay has to settle first. Killing the worker mid-call makes the app
        // report a failure after the hub may already have paid. Other Lightning calls are cut off.
        await awaitLightningPaymentQuiescence();
        terminateCryptoWorker();
        try {
          await endWalletSecretsSessionReliably();
        } finally {
          // The session ends first, so a lightning worker that a late call starts cannot decrypt.
          terminateLightningWorker();
          resetSecretsChannel();
          clearLegacySessionState();
          set({ _worker: null, error: null, workerHealth: 'initializing', workerError: null });
        }
      }
    },

    terminateWorker: () => {
      terminateCryptoWorker();
      set({ _worker: null, error: null, workerHealth: 'initializing', workerError: null });
    },
  };
});
