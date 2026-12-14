import { proxy, wrap, type Remote } from 'comlink';
import { bindPeerPageEndpoint, pageServiceWithoutSecretsPort } from '@/workers/peer-page-endpoint';
import { serializeSelectedOutpointsForWasm } from '@/lib/wallet/manual-utxo-selection';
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
import {
  mapWireBalanceToDomain,
  mapWireExternalReceiveGapToDomain,
  mapWireCreateWalletResultToDomain,
  mapWireDescriptorPairToDomain,
  mapWireDraftPsbtResultToDomain,
  mapWireLabSignResultToDomain,
  mapWirePrepareOnchainSendResultToDomain,
  mapWireSyncResultToDomain,
  mapWireTransactionListToDomain,
  mapWireWalletUtxoListToDomain,
  parseWasmJsonWire,
} from './crypto-wire-mappers';
import type { MigrateWalletSecretsPayloadParams, WalletUtxoRow } from './crypto-api';
import type {
  WireBalanceInfo,
  WireExternalReceiveGap,
  WireCreateWalletResult,
  WireDescriptorPair,
  WireDraftPsbtResult,
  WireLabSignResult,
  WirePrepareOnchainSendResult,
  WireSyncResult,
  WireTransactionDetails,
  WireWalletUtxoRow,
} from './crypto-wire-types';
import type { EncryptedBlobMessage, SecretsChannelService } from './secrets-channel-types';
import {
  parseWalletPayloadJson,
  type WalletSecretsPayload,
} from '@/lib/wallet/wallet-domain-types';
import {
  BUMPER_ACCOUNT_ID,
  BUMPER_ADDRESS_TYPE,
} from '@/lib/wallet/bumper-segwit0-policy';
import { normalizeMnemonic } from '@/lib/wallet/normalize-mnemonic';
import {
  applyDescriptorWalletChangesetFields,
  findOrCreateDescriptorWalletRowEncrypted,
  patchLastSuccessfulEsploraSyncAtEncrypted,
  persistBumperSegwit0SidecarEncrypted,
  toBumperSegwit0RowView,
} from '@/workers/descriptor-wallet-payload-patch';
import { sumMainnetOnChainBalanceFromEncryptedPayload as sumMainnetBalanceFromPayload } from '@/workers/mainnet-onchain-balance-from-payload';
import { applyPendingWalletDataMigrationsEncrypted } from '@/workers/wallet-data-migration-payload';
import { rethrowWasmCryptoErrorForComlink } from '@/lib/shared/wasm-crypto-error';
import {
  type DecryptedSigningMaterial,
  replaceActiveWalletEncryptedMnemonic,
  setActiveWalletSigningContext,
  withDecryptedSigningMnemonic,
} from './active-wallet-signing-context';

type BitcoinCodexCryptoModule = typeof import('@/wasm-pkg/bitcoin_codex_crypto');

let cryptoWasmModule: BitcoinCodexCryptoModule | null = null;
let wasmInitError: string | null = null;
let secretsProxy: Remote<SecretsChannelService> | null = null;

let lightningWasm: typeof import('@/wasm-pkg/bitcoin_codex_lightning') | null = null;

async function getLightningWasm() {
  if (!lightningWasm) {
    lightningWasm = await import('@/wasm-pkg/bitcoin_codex_lightning');
  }
  return lightningWasm;
}

async function getWasm(): Promise<BitcoinCodexCryptoModule> {
  if (wasmInitError) {
    throw new Error(`WASM init failed: ${wasmInitError}`);
  }
  if (!cryptoWasmModule) {
    cryptoWasmModule = await import('@/wasm-pkg/bitcoin_codex_crypto');
  }
  return cryptoWasmModule;
}

/** Ensures structured `{ code, message }` WASM errors survive Comlink on the main thread. */
async function invokeWasmCrypto<T>(
  run: (wasmModule: BitcoinCodexCryptoModule) => T | Promise<T>,
): Promise<T> {
  try {
    const wasmModule = await getWasm();
    return await run(wasmModule);
  } catch (err) {
    return rethrowWasmCryptoErrorForComlink(err);
  }
}

type FundingPsbtWasm = {
  sign_funding_psbt(
    psbtBase64: string,
    mnemonic: string,
    addressType: string,
    accountId: number,
  ): Promise<unknown>;
  apply_unconfirmed_funding_transaction(
    rawTxHex: string,
    lastSeenUnixSeconds: bigint,
  ): Promise<void>;
};

function fundingPsbtWasm(wasmModule: BitcoinCodexCryptoModule): FundingPsbtWasm {
  return wasmModule as unknown as FundingPsbtWasm;
}

type P2aCpfpWasm = {
  sign_p2a_cpfp_child(
    parentTxHex: string,
    effectiveFeeRateSatPerVb: number,
    mnemonic: string,
    addressType: string,
    accountId: number,
  ): Promise<string>;
};

function p2aCpfpWasm(wasmModule: BitcoinCodexCryptoModule): P2aCpfpWasm {
  return wasmModule as unknown as P2aCpfpWasm;
}

type LabSignWasmParams = {
  utxosJson: string
  toAddress: string
  amountSats: bigint
  feeRateSatPerVb: number
  changeAddress: string
  applyChangeFreeBump: boolean
  mnemonic: string
  addressType: string
  accountId: number
}

type LabSignWasm = {
  build_and_sign_lab_transaction(params: LabSignWasmParams): Promise<unknown>
}

function labSignWasm(wasmModule: BitcoinCodexCryptoModule): LabSignWasm {
  return wasmModule as unknown as LabSignWasm;
}

async function initWasm() {
  try {
    cryptoWasmModule = await import('@/wasm-pkg/bitcoin_codex_crypto');
    console.info('[crypto.worker] WASM module loaded successfully');
  } catch (err) {
    wasmInitError = err instanceof Error ? err.message : String(err);
    console.error('[crypto.worker] WASM init failed:', wasmInitError);
  }
}

initWasm();

function requestDecrypt(encryptedBlob: EncryptedBlobMessage): Promise<string> {
  if (!secretsProxy) return Promise.reject(new Error('Secrets port not set'));
  return secretsProxy.decrypt(encryptedBlob);
}

function requestEncrypt(plaintext: string): Promise<EncryptedBlobMessage> {
  if (!secretsProxy) return Promise.reject(new Error('Secrets port not set'));
  return secretsProxy.encrypt(plaintext);
}

/** One WASM sign call with the active wallet's mnemonic decrypted for that call. */
function invokeWasmCryptoWithSigningMaterial<T>(
  run: (
    wasmModule: BitcoinCodexCryptoModule,
    signingMaterial: DecryptedSigningMaterial,
  ) => T | Promise<T>,
): Promise<T> {
  return withDecryptedSigningMnemonic(requestDecrypt, (signingMaterial) =>
    invokeWasmCrypto((wasmModule) => run(wasmModule, signingMaterial)),
  );
}

/** Shape stored in DB / returned to main (transferable fields only). */
type EncryptedBlobStoreFields = {
  ciphertext: Uint8Array;
  iv: Uint8Array;
  salt: Uint8Array;
  kdfPhc: EncryptedBlobMessage['kdfPhc'];
};

function encryptedBlobMessageToStoreFields(
  blob: EncryptedBlobMessage
): EncryptedBlobStoreFields {
  return {
    ciphertext: blob.ciphertext,
    iv: blob.iv,
    salt: blob.salt,
    kdfPhc: blob.kdfPhc,
  };
}

async function encryptPlaintextToStoreFields(
  plaintext: string
): Promise<EncryptedBlobStoreFields> {
  const encryptedBlob = await requestEncrypt(plaintext);
  return encryptedBlobMessageToStoreFields(encryptedBlob);
}

function buildInitialWalletSecretsPayload({
  network,
  addressType,
  accountId,
  walletResult,
}: {
  network: BitcoinNetwork;
  addressType: AddressType;
  accountId: number;
  walletResult: CreateWalletResult;
}): WalletSecretsPayload {
  return {
    descriptorWallets: [
      {
        network,
        addressType,
        accountId,
        externalDescriptor: walletResult.externalDescriptor,
        internalDescriptor: walletResult.internalDescriptor,
        changeSet: walletResult.changesetJson,
        fullScanDone: false,
      },
    ],
    lightningNwcConnections: [],
    arkadeAccounts: [],
    activeArkadeAccountIdByNetwork: {},
    barkAccounts: [],
  };
}

async function encryptWalletSecretsPayloadAndMnemonic({
  payload,
  mnemonicPlaintext,
}: {
  payload: WalletSecretsPayload;
  mnemonicPlaintext: string;
}): Promise<{
  encryptedPayload: EncryptedBlobStoreFields;
  encryptedMnemonic: EncryptedBlobStoreFields;
}> {
  const encryptedPayload = await encryptPlaintextToStoreFields(JSON.stringify(payload));
  const encryptedMnemonic = await encryptPlaintextToStoreFields(mnemonicPlaintext);
  return { encryptedPayload, encryptedMnemonic };
}

function findDescriptorWalletInPayload({
  payload,
  network,
  addressType,
  accountId,
}: {
  payload: WalletSecretsPayload;
  network: BitcoinNetwork;
  addressType: AddressType;
  accountId: number;
}): DescriptorWalletData | undefined {
  return payload.descriptorWallets.find(
    (descriptorWallet) =>
      descriptorWallet.network === network &&
      descriptorWallet.addressType === addressType &&
      descriptorWallet.accountId === accountId
  );
}

type EncryptedDescriptorWalletLookup = {
  encryptedPayload: EncryptedBlobMessage;
  network: BitcoinNetwork;
  addressType: AddressType;
  accountId: number;
};

/** Decrypts the payload via the secrets channel and returns the matching descriptor wallet. */
async function readDescriptorWalletFromEncryptedPayload(
  lookup: EncryptedDescriptorWalletLookup,
): Promise<DescriptorWalletData | undefined> {
  const { encryptedPayload, network, addressType, accountId } = lookup;
  const plaintext = await requestDecrypt(encryptedPayload);
  const payload = parseWalletPayloadJson(plaintext);
  return findDescriptorWalletInPayload({ payload, network, addressType, accountId });
}

async function findOrCreateDescriptorWalletRow(
  params: {
    encryptedPayload: EncryptedBlobMessage;
    encryptedMnemonic: EncryptedBlobMessage;
    targetNetwork: BitcoinNetwork;
    targetAddressType: AddressType;
    targetAccountId: number;
  },
  createWalletExport: 'create_wallet' | 'create_wallet_without_activating',
) {
  const {
    encryptedPayload,
    encryptedMnemonic,
    targetNetwork,
    targetAddressType,
    targetAccountId,
  } = params;
  const created = await findOrCreateDescriptorWalletRowEncrypted(
    {
      decrypt: requestDecrypt,
      encrypt: encryptPlaintextToStoreFields,
      deriveDescriptorWalletRow: async ({ mnemonic, network, addressType, accountId }) => {
        const walletResultWire = await invokeWasmCrypto((wasmModule) =>
          wasmModule[createWalletExport](mnemonic, network, addressType, accountId),
        );
        const walletResult = mapWireCreateWalletResultToDomain(
          walletResultWire as WireCreateWalletResult,
        );
        return {
          externalDescriptor: walletResult.externalDescriptor,
          internalDescriptor: walletResult.internalDescriptor,
          changesetJson: walletResult.changesetJson,
        };
      },
    },
    {
      encryptedPayload,
      encryptedMnemonic,
      network: targetNetwork,
      addressType: targetAddressType,
      accountId: targetAccountId,
    },
  );
  return {
    descriptorWalletData: created.descriptorWalletData,
    encryptedPayloadToStore: created.encryptedPayloadToStore,
    encryptedMnemonicToStore: null,
  };
}

async function openLocalWalletSession(params: {
  externalDescriptor: string;
  internalDescriptor: string;
  network: BitcoinNetwork;
  changesetJson: string;
  useEmptyChain: boolean;
}): Promise<{
  getBalance: () => Promise<BalanceInfo>;
  exportChangeset: () => Promise<string>;
  free: () => void;
}> {
  const {
    externalDescriptor,
    internalDescriptor,
    network,
    changesetJson,
    useEmptyChain,
  } = params;
  return invokeWasmCrypto((wasmModule) => {
    const session = new wasmModule.WalletSession(
      externalDescriptor,
      internalDescriptor,
      network,
      changesetJson,
      useEmptyChain,
    );
    return {
      getBalance: async () => {
        const wire = await invokeWasmCrypto(() => session.get_balance());
        return mapWireBalanceToDomain(wire as WireBalanceInfo);
      },
      exportChangeset: async () =>
        invokeWasmCrypto(() => session.export_changeset()),
      free: () => {
        session.free();
      },
    };
  });
}

function installCryptoSecretsPort(port: MessagePort): void {
  secretsProxy = wrap<SecretsChannelService>(port);
}

const cryptoService = {
  async ping(): Promise<boolean> {
    await getWasm();
    return true;
  },

  async generateMnemonic(wordCount: 12 | 24): Promise<string> {
    return invokeWasmCrypto((wasmModule) => wasmModule.generate_mnemonic(wordCount));
  },

  async validateMnemonic(mnemonic: string): Promise<boolean> {
    return invokeWasmCrypto((wasmModule) => wasmModule.validate_mnemonic(mnemonic));
  },

  async deriveDescriptors(params: {
    mnemonic: string;
    network: BitcoinNetwork;
    addressType: AddressType;
    accountId: number;
  }): Promise<DescriptorPair> {
    const { mnemonic, network, addressType, accountId } = params;
    const wire = await invokeWasmCrypto((wasmModule) =>
      wasmModule.derive_descriptors(mnemonic, network, addressType, accountId),
    );
    return mapWireDescriptorPairToDomain(wire as WireDescriptorPair);
  },

  async createWallet(params: {
    mnemonic: string;
    network: BitcoinNetwork;
    addressType: AddressType;
    accountId: number;
  }): Promise<CreateWalletResult> {
    const { mnemonic, network, addressType, accountId } = params;
    const wire = await invokeWasmCrypto((wasmModule) =>
      wasmModule.create_wallet(mnemonic, network, addressType, accountId),
    );
    return mapWireCreateWalletResultToDomain(wire as WireCreateWalletResult);
  },

  async loadWallet(params: {
    externalDescriptor: string;
    internalDescriptor: string;
    network: BitcoinNetwork;
    changesetJson: string;
    useEmptyChain: boolean;
    encryptedMnemonic: EncryptedBlobMessage;
    addressType: AddressType;
    accountId: number;
  }): Promise<boolean> {
    const {
      externalDescriptor,
      internalDescriptor,
      network,
      changesetJson,
      useEmptyChain,
      encryptedMnemonic,
      addressType,
      accountId,
    } = params;
    const loaded = await invokeWasmCrypto((wasmModule) =>
      wasmModule.load_wallet(
        externalDescriptor,
        internalDescriptor,
        network,
        changesetJson,
        useEmptyChain,
      ),
    );
    setActiveWalletSigningContext({ encryptedMnemonic, addressType, accountId });
    return loaded;
  },

  async openWalletSession(params: {
    externalDescriptor: string;
    internalDescriptor: string;
    network: BitcoinNetwork;
    changesetJson: string;
    useEmptyChain: boolean;
  }): Promise<import('./crypto-api').WalletSessionHandle> {
    const session = await openLocalWalletSession(params);
    // Comlink cannot structured-clone function objects; proxy keeps the handle on the worker.
    return proxy(session);
  },

  async sumMainnetOnChainBalanceFromEncryptedPayload(params: {
    encryptedPayload: EncryptedBlobMessage;
  }): Promise<import('./crypto-api').MainnetOnChainBalanceFromPayload> {
    return sumMainnetBalanceFromPayload(
      {
        decrypt: requestDecrypt,
        openSession: (sessionParams) => openLocalWalletSession(sessionParams),
      },
      params.encryptedPayload,
    );
  },

  async changesetWithSyntheticConfirmedReceive(params: {
    externalDescriptor: string;
    internalDescriptor: string;
    network: BitcoinNetwork;
    changesetJson: string;
    amountSats: number;
  }): Promise<string> {
    if (!import.meta.env.DEV) {
      throw new Error('Synthetic confirmed receive is only available in dev builds');
    }
    const {
      externalDescriptor,
      internalDescriptor,
      network,
      changesetJson,
      amountSats,
    } = params;
    return invokeWasmCrypto((wasmModule) =>
      wasmModule.changeset_with_synthetic_confirmed_receive(
        externalDescriptor,
        internalDescriptor,
        network,
        changesetJson,
        BigInt(amountSats),
      ),
    );
  },

  async getNewAddress(): Promise<string> {
    return invokeWasmCrypto((wasmModule) => wasmModule.get_new_address());
  },

  async getCurrentAddress(): Promise<string> {
    return invokeWasmCrypto((wasmModule) => wasmModule.get_current_address());
  },

  async getExternalReceiveGap(): Promise<import('./crypto-api').ExternalReceiveGap> {
    const wire = await invokeWasmCrypto((wasmModule) => wasmModule.get_external_receive_gap());
    return mapWireExternalReceiveGapToDomain(wire as WireExternalReceiveGap);
  },

  async buildAndSignLabTransaction(params: {
    utxosJson: string;
    toAddress: string;
    amountSats: number;
    feeRateSatPerVb: number;
    changeAddress: string;
    applyChangeFreeBump?: boolean;
  }): Promise<import('./crypto-api').BuildAndSignLabTransactionResult> {
    const {
      utxosJson,
      toAddress,
      amountSats,
      feeRateSatPerVb,
      changeAddress,
      applyChangeFreeBump = false,
    } = params;
    const wasmLabSignResponse = await invokeWasmCryptoWithSigningMaterial(
      (wasmModule, { mnemonic, addressType, accountId }) =>
        labSignWasm(wasmModule).build_and_sign_lab_transaction({
          utxosJson,
          toAddress,
          amountSats: BigInt(amountSats),
          feeRateSatPerVb,
          changeAddress,
          applyChangeFreeBump,
          mnemonic,
          addressType,
          accountId,
        }),
    );
    return mapWireLabSignResultToDomain(
      parseWasmJsonWire<WireLabSignResult>(wasmLabSignResponse),
    );
  },

  async draftLabPsbtTransaction(params: {
    utxosJson: string;
    toAddress: string;
    amountSats: number;
    feeRateSatPerVb: number;
    changeAddress: string;
    applyChangeFreeBump?: boolean;
  }): Promise<import('./crypto-api').DraftLabPsbtTransactionResult> {
    const {
      utxosJson,
      toAddress,
      amountSats,
      feeRateSatPerVb,
      changeAddress,
      applyChangeFreeBump = false,
    } = params;
    const wasmDraftPsbtResponse = await invokeWasmCrypto((wasmModule) =>
      wasmModule.draft_lab_psbt_transaction(
        utxosJson,
        toAddress,
        BigInt(amountSats),
        feeRateSatPerVb,
        changeAddress,
        applyChangeFreeBump,
      ),
    );
    return mapWireDraftPsbtResultToDomain(
      parseWasmJsonWire<WireDraftPsbtResult>(wasmDraftPsbtResponse),
    );
  },

  async getLabChangeAddress(): Promise<string> {
    return invokeWasmCrypto((wasmModule) => wasmModule.get_lab_change_address());
  },

  async labEntityDraftPsbtTransaction(
    params: import('./crypto-api').LabEntityDraftPsbtTransactionParams,
  ): Promise<import('./crypto-api').DraftLabPsbtTransactionResult> {
    const wasmLabEntityDraftPsbtResponse = await invokeWasmCrypto((wasmModule) =>
      wasmModule.lab_entity_draft_psbt_transaction(
        params.mnemonic,
        params.changesetJson,
        params.network,
        params.addressType,
        params.accountId,
        params.utxosJson,
        params.toAddress,
        BigInt(params.amountSats),
        params.feeRateSatPerVb,
      ),
    );
    return mapWireDraftPsbtResultToDomain(
      parseWasmJsonWire<WireDraftPsbtResult>(wasmLabEntityDraftPsbtResponse),
    );
  },

  async labEntityBuildAndSignTransaction(
    params: import('./crypto-api').LabEntityBuildAndSignTransactionParams,
  ): Promise<unknown> {
    return invokeWasmCrypto((wasmModule) =>
      wasmModule.lab_entity_build_and_sign_transaction(
        params.mnemonic,
        params.changesetJson,
        params.network,
        params.addressType,
        params.accountId,
        params.utxosJson,
        params.toAddress,
        BigInt(params.amountSats),
        params.feeRateSatPerVb,
        params.applyChangeFreeBump ?? false,
      ),
    );
  },

  async getBalance(): Promise<BalanceInfo> {
    const wire = await invokeWasmCrypto((wasmModule) => wasmModule.get_balance());
    return mapWireBalanceToDomain(wire as WireBalanceInfo);
  },

  async getLocalChainTipHeight(): Promise<number> {
    return invokeWasmCrypto((wasmModule) => wasmModule.get_local_chain_tip_height());
  },

  async exportChangeset(): Promise<string> {
    return invokeWasmCrypto((wasmModule) => wasmModule.export_changeset());
  },

  async syncWallet(esploraUrl: string): Promise<SyncResult> {
    const wire = await invokeWasmCrypto((wasmModule) => wasmModule.sync_wallet(esploraUrl));
    return mapWireSyncResultToDomain(wire as WireSyncResult);
  },

  async fullScanWallet(esploraUrl: string, stopGap: number): Promise<SyncResult> {
    const wire = await invokeWasmCrypto((wasmModule) =>
      wasmModule.full_scan_wallet(esploraUrl, stopGap),
    );
    return mapWireSyncResultToDomain(wire as WireSyncResult);
  },

  async buildTransaction(params: {
    toAddress: string;
    amountSats: number;
    feeRateSatPerVb: number;
    network: BitcoinNetwork;
  }): Promise<string> {
    const { toAddress, amountSats, feeRateSatPerVb, network } = params;
    return invokeWasmCrypto((wasmModule) =>
      wasmModule.build_transaction(
        toAddress,
        BigInt(amountSats),
        feeRateSatPerVb,
        network,
      ),
    );
  },

  async bitcoinAddressIsValid(
    address: string,
    network: BitcoinNetwork,
  ): Promise<boolean> {
    return invokeWasmCrypto((wasmModule) =>
      wasmModule.bitcoin_address_is_valid(address, network),
    );
  },

  async prepareOnchainSendTransaction(params: {
    toAddress: string;
    amountSats: number;
    feeRateSatPerVb: number;
    network: BitcoinNetwork;
    applyChangeFreeBump?: boolean;
    selectedOutpoints?: import('./crypto-api').UtxoOutpoint[];
  }): Promise<import('./crypto-api').PrepareOnchainSendResult> {
    const {
      toAddress,
      amountSats,
      feeRateSatPerVb,
      network,
      applyChangeFreeBump = false,
      selectedOutpoints,
    } = params;
    const selectedOutpointsJson = serializeSelectedOutpointsForWasm(selectedOutpoints);
    const wasmPrepareResult = await invokeWasmCrypto((wasmModule) =>
      wasmModule.prepare_onchain_send_transaction(
        toAddress,
        BigInt(amountSats),
        feeRateSatPerVb,
        network,
        applyChangeFreeBump,
        selectedOutpointsJson,
      ),
    );
    return mapWirePrepareOnchainSendResultToDomain(
      parseWasmJsonWire<WirePrepareOnchainSendResult>(wasmPrepareResult),
    );
  },

  async listWalletUtxos(): Promise<WalletUtxoRow[]> {
    const wasmListResult = await invokeWasmCrypto((wasmModule) =>
      wasmModule.list_wallet_utxos(),
    );
    return mapWireWalletUtxoListToDomain(
      parseWasmJsonWire<WireWalletUtxoRow[]>(wasmListResult),
    );
  },

  async signAndExtractTransaction(psbtBase64: string): Promise<string> {
    return invokeWasmCryptoWithSigningMaterial((wasmModule, { mnemonic, addressType, accountId }) =>
      wasmModule.sign_and_extract_transaction(psbtBase64, mnemonic, addressType, accountId),
    );
  },

  async signP2aCpfpChild(
    params: import('./crypto-api').SignP2aCpfpChildParams,
  ): Promise<string> {
    return invokeWasmCryptoWithSigningMaterial((wasmModule, { mnemonic, addressType, accountId }) =>
      p2aCpfpWasm(wasmModule).sign_p2a_cpfp_child(
        params.parentTxHex,
        params.effectiveFeeRateSatPerVb,
        mnemonic,
        addressType,
        accountId,
      ),
    );
  },

  async signFundingPsbt(psbtBase64: string): Promise<import('./crypto-api').SignedFundingPsbt> {
    const signed = await invokeWasmCryptoWithSigningMaterial(
      (wasmModule, { mnemonic, addressType, accountId }) =>
        fundingPsbtWasm(wasmModule).sign_funding_psbt(psbtBase64, mnemonic, addressType, accountId),
    );
    return parseWasmJsonWire<import('./crypto-api').SignedFundingPsbt>(signed);
  },

  async applyUnconfirmedFundingTx(
    rawTxHex: string,
    lastSeenUnixSeconds: number,
  ): Promise<void> {
    await invokeWasmCrypto((wasmModule) =>
      fundingPsbtWasm(wasmModule).apply_unconfirmed_funding_transaction(
        rawTxHex,
        BigInt(lastSeenUnixSeconds),
      ),
    );
  },

  async broadcastTransaction(
    rawTxHex: string,
    esploraUrl: string
  ): Promise<string> {
    return invokeWasmCrypto((wasmModule) =>
      wasmModule.broadcast_transaction(rawTxHex, esploraUrl),
    );
  },

  async getTransactionList(): Promise<TransactionDetails[]> {
    const wireList = await invokeWasmCrypto((wasmModule) =>
      wasmModule.get_transaction_list(),
    );
    return mapWireTransactionListToDomain(wireList as WireTransactionDetails[]);
  },

  async resolveDescriptorWallet(params: {
    encryptedPayload: EncryptedBlobMessage;
    encryptedMnemonic: EncryptedBlobMessage;
    targetNetwork: BitcoinNetwork;
    targetAddressType: AddressType;
    targetAccountId: number;
  }) {
    return findOrCreateDescriptorWalletRow(params, 'create_wallet')
  },

  async createDescriptorWalletRowIfMissing(params: {
    encryptedPayload: EncryptedBlobMessage;
    encryptedMnemonic: EncryptedBlobMessage;
    targetNetwork: BitcoinNetwork;
    targetAddressType: AddressType;
    targetAccountId: number;
  }) {
    return findOrCreateDescriptorWalletRow(params, 'create_wallet_without_activating')
  },

  async updateDescriptorWalletChangeset(params: {
    encryptedPayload: EncryptedBlobMessage;
    network: BitcoinNetwork;
    addressType: AddressType;
    accountId: number;
    changesetJson: string;
    markFullScanDone?: boolean;
    lastSuccessfulEsploraSyncAt?: string;
  }) {
    const {
      encryptedPayload,
      network,
      addressType,
      accountId,
      changesetJson,
      markFullScanDone,
      lastSuccessfulEsploraSyncAt,
    } = params;
    const plaintext = await requestDecrypt(encryptedPayload);
    const payload = parseWalletPayloadJson(plaintext);
    const descriptorWallet = findDescriptorWalletInPayload({
      payload,
      network,
      addressType,
      accountId,
    });
    if (!descriptorWallet) {
      throw new Error(
        `No descriptor wallet found for ${network}/${addressType}/${accountId}`
      );
    }
    applyDescriptorWalletChangesetFields(descriptorWallet, {
      changesetJson,
      markFullScanDone,
      lastSuccessfulEsploraSyncAt,
    });
    const newPlaintext = JSON.stringify(payload);
    const newBlob = await requestEncrypt(newPlaintext);
    return encryptedBlobMessageToStoreFields(newBlob);
  },

  async patchLastSuccessfulEsploraSyncAt(params: {
    encryptedPayload: EncryptedBlobMessage;
    network: BitcoinNetwork;
    addressType: AddressType;
    accountId: number;
    syncedAtIso: string;
  }) {
    return patchLastSuccessfulEsploraSyncAtEncrypted(
      { decrypt: requestDecrypt, encrypt: requestEncrypt },
      params,
    );
  },

  async ensureBumperSegwit0Row(params: {
    encryptedPayload: EncryptedBlobMessage;
    encryptedMnemonic: EncryptedBlobMessage;
    network: BitcoinNetwork;
  }) {
    const created = await findOrCreateDescriptorWalletRow(
      {
        encryptedPayload: params.encryptedPayload,
        encryptedMnemonic: params.encryptedMnemonic,
        targetNetwork: params.network,
        targetAddressType: BUMPER_ADDRESS_TYPE,
        targetAccountId: BUMPER_ACCOUNT_ID,
      },
      'create_wallet_without_activating',
    );
    return {
      encryptedPayloadToStore: created.encryptedPayloadToStore,
      bumperRow: toBumperSegwit0RowView(created.descriptorWalletData),
    };
  },

  async persistBumperSegwit0Sidecar(params: {
    encryptedPayload: EncryptedBlobMessage;
    network: BitcoinNetwork;
    changesetJson: string;
    markFullScanDone: boolean;
    lastSuccessfulEsploraSyncAt?: string;
  }) {
    return persistBumperSegwit0SidecarEncrypted(
      { decrypt: requestDecrypt, encrypt: requestEncrypt },
      params,
    );
  },

  async migrateWalletSecretsPayload(params: MigrateWalletSecretsPayloadParams) {
    const encryptedPayload = await applyPendingWalletDataMigrationsEncrypted(
      {
        decrypt: requestDecrypt,
        encrypt: requestEncrypt,
        toPublicDescriptor: (descriptor) =>
          invokeWasmCrypto((wasmModule) =>
            wasmModule.public_descriptor_from_private(descriptor),
          ),
      },
      params,
    );
    return encryptedBlobMessageToStoreFields(encryptedPayload);
  },

  async readLastSuccessfulEsploraSyncAtForDescriptorWallet(
    params: EncryptedDescriptorWalletLookup,
  ): Promise<string | undefined> {
    const descriptorWallet = await readDescriptorWalletFromEncryptedPayload(params);
    return descriptorWallet?.lastSuccessfulEsploraSyncAt;
  },

  async readExternalPublicDescriptorForDescriptorWallet(
    params: EncryptedDescriptorWalletLookup,
  ): Promise<string | undefined> {
    const descriptorWallet = await readDescriptorWalletFromEncryptedPayload(params);
    if (!descriptorWallet) return undefined;
    return invokeWasmCrypto((wasmModule) =>
      wasmModule.public_descriptor_from_private(descriptorWallet.externalDescriptor),
    );
  },

  async toPublicDescriptor(descriptor: string): Promise<string> {
    return invokeWasmCrypto((wasmModule) => wasmModule.public_descriptor_from_private(descriptor));
  },

  async setActiveWalletEncryptedMnemonic(encryptedMnemonic: EncryptedBlobMessage): Promise<void> {
    replaceActiveWalletEncryptedMnemonic(encryptedMnemonic);
  },

  async createWalletAndEncryptSecrets(params: {
    network: BitcoinNetwork;
    addressType: AddressType;
    accountId: number;
    wordCount: 12 | 24;
  }) {
    const { network, addressType, accountId, wordCount } = params;
    const { mnemonic, walletResult } = await invokeWasmCrypto(async (wasmModule) => {
      const generatedMnemonic = wasmModule.generate_mnemonic(wordCount);
      const createdWalletWire = wasmModule.create_wallet(
        generatedMnemonic,
        network,
        addressType,
        accountId,
      );
      return {
        mnemonic: generatedMnemonic,
        walletResult: mapWireCreateWalletResultToDomain(
          createdWalletWire as WireCreateWalletResult,
        ),
      };
    });
    const payload = buildInitialWalletSecretsPayload({
      network,
      addressType,
      accountId,
      walletResult,
    });
    const { encryptedPayload, encryptedMnemonic } =
      await encryptWalletSecretsPayloadAndMnemonic({
        payload,
        mnemonicPlaintext: mnemonic,
      });
    setActiveWalletSigningContext({ encryptedMnemonic, addressType, accountId });
    return {
      encryptedPayload,
      encryptedMnemonic,
      walletResult,
      mnemonicForBackup: mnemonic,
    };
  },

  async importWalletAndEncryptSecrets(params: {
    mnemonic: string;
    network: BitcoinNetwork;
    addressType: AddressType;
    accountId: number;
  }) {
    const { network, addressType, accountId } = params;
    const mnemonic = normalizeMnemonic(params.mnemonic);
    const walletResultWire = await invokeWasmCrypto((wasmModule) =>
      wasmModule.create_wallet(mnemonic, network, addressType, accountId),
    );
    const walletResult = mapWireCreateWalletResultToDomain(
      walletResultWire as WireCreateWalletResult,
    );
    const payload = buildInitialWalletSecretsPayload({
      network,
      addressType,
      accountId,
      walletResult,
    });
    const { encryptedPayload, encryptedMnemonic } =
      await encryptWalletSecretsPayloadAndMnemonic({
        payload,
        mnemonicPlaintext: mnemonic,
      });
    setActiveWalletSigningContext({ encryptedMnemonic, addressType, accountId });
    return {
      encryptedPayload,
      encryptedMnemonic,
      walletResult,
    };
  },

  async generateNodeId(seed: Uint8Array): Promise<NodeInfo> {
    const lightningWasm = await getLightningWasm();
    const currentTimeSecs = BigInt(Math.floor(Date.now() / 1000));
    const currentTimeNanos = 0;
    const nodeId = lightningWasm.generate_node_id(seed, currentTimeSecs, currentTimeNanos);
    return { nodeId };
  },
};

bindPeerPageEndpoint({
  pageService: pageServiceWithoutSecretsPort(cryptoService),
  installSecretsPort: installCryptoSecretsPort,
});
