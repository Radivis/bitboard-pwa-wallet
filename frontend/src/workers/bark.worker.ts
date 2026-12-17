import { wrap, type Remote } from 'comlink'
import { bindPeerPageEndpoint, pageServiceWithoutSecretsPort } from '@/workers/peer-page-endpoint'
import { readBarkBalance } from '@/lib/bark/bark-balance'
import { readBarkReceivePaymentCount } from '@/lib/bark/bark-receive-count'
import { pendingActionsFromWasm } from '@/lib/bark/bark-pending-actions'
import {
  readBarkExitChainNotices,
  vtxoIdsMissingSpentOutput,
  type BarkExitNodeSweepKind,
  type BarkExitNodeSweepVtxoItem,
  type BarkExitSpentOutput,
} from '@/lib/bark/bark-exit-seizure'
import {
  readBarkNextRefreshSchedule,
  readBarkRefreshStatus,
  type BarkNextRefreshSchedule,
} from '@/lib/bark/bark-refresh-status'
import {
  barkArkoorSendDepsFromWasm,
  performBarkArkoorSend,
} from '@/lib/bark/perform-bark-arkoor-send'
import { listVtxosFromWasm } from '@/lib/bark/bark-vtxo-list'
import {
  boardPsbtFromWasm,
  estimateBoardOffchainFeeFromWasm,
  historyFromWasm,
  prepareBoardFundingFromWasm,
} from '@/lib/bark/bark-board-session'
import {
  estimateOffboardAllFromWasm,
  estimateSendOnchainFromWasm,
  offboardAllFromWasm,
  sendOnchainFromWasm,
} from '@/lib/bark/bark-offboard-session'
import {
  broadcastEmergencyExitClaimFromWasm,
  cancelEmergencyExitFromWasm,
  drainEmergencyExitsFromWasm,
  estimateEmergencyExitFromWasm,
  listEmergencyExitsFromWasm,
  progressEmergencyExitsFromWasm,
  provideEmergencyExitCpfpFromWasm,
  startEmergencyExitFromWasm,
  syncEmergencyExitsFromWasm,
  exitTopologyFromWasm,
} from '@/lib/bark/bark-emergency-exit-session'
import {
  readBarkLastRevealedKeyIndex,
  readBarkRevealedReceiveAddress,
  receiveKeyIndexForSessionOpen,
} from '@/lib/bark/bark-receive-cursor'
import {
  BARK_REGTEST_ESPLORA_URL,
  BARK_REGTEST_SERVER_URL,
  isE2eBarkRegtestControlEnabled,
} from '@/lib/bark/e2e/bark-regtest-env'
import { readRegtestRecordEnvelopeForE2e } from '@/lib/bark/e2e/read-regtest-record-envelope-for-e2e'
import { holdBarkEnvelopeUntilCompanionIsStored } from '@/lib/bark/hold-bark-envelope-until-companion-is-stored'
import { loadBitcoinCodexBarkWasm, type BitcoinCodexBarkWasm } from '@/lib/bark/load-bitcoin-codex-bark-wasm'
import {
  assertBarkRecordEnvelopeWithinSizeLimit,
  isBarkReceiveKeyIndex,
} from '@/lib/wallet/wallet-domain-types'
import type { EncryptedWalletSecretsHost } from '@/lib/wallet/encrypted-wallet-secrets-host'
import type {
  BarkArkoorSendParams,
  BarkArkoorSendResult,
  BarkBalanceParts,
  BarkBoardAccepted,
  BarkBoardFeeEstimate,
  BarkEmergencyExitDrain,
  BarkEmergencyExitEstimate,
  BarkEmergencyExitFeePrefs,
  BarkEmergencyExitProgress,
  BarkEmergencyExitRow,
  BarkOffboardFeeEstimate,
  BarkExitGraph,
  BarkMovementRow,
  BarkPendingAction,
  BarkVtxoList,
  PendingEmergencyClaim,
  BarkPreparedBoardFunding,
  BarkRevealedReceiveAddress,
  BarkService,
  BarkSyncResult,
  OpenBarkSessionParams,
  OpenBarkSessionResult,
} from '@/workers/bark-api'
import type { BarkEmergencyExitFeePreset, BarkRailNetwork } from '@/lib/wallet/wallet-domain-types'
import {
  createBarkCallQueue,
  durableCheckpointFlush,
  finishBarkMutation,
  type BarkRailFlushMetadata,
} from '@/workers/bark-durable-flush'
import {
  clearExitChainNotice as clearExitChainNoticeInPayload,
  mergeExitChainNotice as mergeExitChainNoticeInPayload,
  persistBarkProtocolState,
  persistOpenedBarkAccount,
  readExitChainNotices as readExitChainNoticesFromPayload,
  readPendingEmergencyClaim as readPendingEmergencyClaimFromPayload,
  readProceedAutomatically as readProceedAutomaticallyFromPayload,
  readRecordEnvelopeForOpen,
  readStoredBarkReceiveKeyIndex,
  writePendingEmergencyClaim as writePendingEmergencyClaimToPayload,
  writeProceedAutomatically as writeProceedAutomaticallyToPayload,
  readEmergencyExitFeePrefs as readEmergencyExitFeePrefsFromPayload,
  writeEmergencyExitFeePreset as writeEmergencyExitFeePresetToPayload,
  writeEmergencyExitMaxFeeRate as writeEmergencyExitMaxFeeRateToPayload,
} from '@/workers/bark-worker-metadata'
import type { SecretsChannelService } from '@/workers/secrets-channel-types'

let barkWasmModule: BitcoinCodexBarkWasm | null = null
let wasmInitError: string | null = null
let secretsProxy: Remote<SecretsChannelService> | null = null
let encryptedWalletSecretsHost:
  | Remote<EncryptedWalletSecretsHost>
  | EncryptedWalletSecretsHost
  | null = null
let openWalletId: number | null = null
let openNetwork: BarkRailNetwork | null = null
const enqueueBarkCall = createBarkCallQueue()

function callBark<T>(operation: () => Promise<T>): Promise<T> {
  return enqueueBarkCall(operation).catch((err: unknown) => rethrowBarkError(err))
}

function rethrowBarkError(err: unknown): never {
  if (err instanceof Error) {
    throw err
  }
  const message =
    typeof err === 'string'
      ? err
      : err != null && typeof err === 'object' && 'message' in err
        ? String((err as { message: unknown }).message)
        : String(err)
  throw new Error(message)
}

function installLoadedBarkWasm(wasm: BitcoinCodexBarkWasm): BitcoinCodexBarkWasm {
  barkWasmModule = wasm
  wasm.bark_set_durable_record_flush_hook(
    durableCheckpointFlush((recordEnvelope) => flushDurableCheckpoint(recordEnvelope)),
  )
  return wasm
}

async function getBarkWasm(): Promise<BitcoinCodexBarkWasm> {
  if (wasmInitError) {
    throw new Error(`WASM init failed: ${wasmInitError}`)
  }
  if (!barkWasmModule) {
    installLoadedBarkWasm(await loadBitcoinCodexBarkWasm())
  }
  return barkWasmModule as BitcoinCodexBarkWasm
}

async function initWasm() {
  try {
    installLoadedBarkWasm(await loadBitcoinCodexBarkWasm())
    console.info('[bark.worker] WASM module loaded successfully')
  } catch (err) {
    wasmInitError = err instanceof Error ? err.message : String(err)
    console.error('[bark.worker] WASM init failed:', wasmInitError)
  }
}

void initWasm()

function requireSecretsProxy(): Remote<SecretsChannelService> {
  if (secretsProxy == null) {
    throw new Error('Secrets port not set')
  }
  return secretsProxy
}

function requireEncryptedHost():
  | Remote<EncryptedWalletSecretsHost>
  | EncryptedWalletSecretsHost {
  if (encryptedWalletSecretsHost == null) {
    throw new Error('Bark encrypted persistence is not configured')
  }
  return encryptedWalletSecretsHost
}

function encryptedPayloadDeps() {
  return {
    secretsProxy: requireSecretsProxy(),
    encryptedHost: requireEncryptedHost(),
  }
}

async function flushDurableCheckpoint(recordEnvelope: string): Promise<void> {
  if (typeof recordEnvelope !== 'string' || recordEnvelope.length === 0) {
    throw new Error('Bark record envelope is empty')
  }
  assertBarkRecordEnvelopeWithinSizeLimit(recordEnvelope)
  const walletId = openWalletId
  const network = openNetwork
  if (walletId == null || network == null) {
    throw new Error('Bark session is not open')
  }
  await persistBarkProtocolState(encryptedPayloadDeps(), walletId, network, { recordEnvelope })
}

async function exportRecordEnvelope(): Promise<string> {
  const wasmModule = await getBarkWasm()
  const recordEnvelope = wasmModule.bark_export_record_envelope()
  if (typeof recordEnvelope !== 'string' || recordEnvelope.length === 0) {
    throw new Error('Bark record envelope is empty')
  }
  assertBarkRecordEnvelopeWithinSizeLimit(recordEnvelope)
  return recordEnvelope
}

async function flushBarkProtocolState(
  walletId: number,
  update: { receiveKeyIndex?: number; lastSuccessfulSyncAt?: string } = {},
): Promise<void> {
  const recordEnvelope = await exportRecordEnvelope()
  const network = openNetwork
  if (network == null) {
    throw new Error('Bark session is not open')
  }
  await persistBarkProtocolState(encryptedPayloadDeps(), walletId, network, {
    recordEnvelope,
    receiveKeyIndex: update.receiveKeyIndex,
    lastSuccessfulSyncAt: update.lastSuccessfulSyncAt,
  })
}

async function mutateBark<T>(
  walletId: number,
  operation: () => Promise<T>,
  metadata: (result: T) => BarkRailFlushMetadata,
): Promise<T> {
  return finishBarkMutation({
    sessionOpen: openWalletId != null,
    operation,
    flushProtocolState: (flushMetadata) => flushBarkProtocolState(walletId, flushMetadata),
    metadata,
  })
}

function requireOpenWalletId(): number {
  if (openWalletId == null) {
    throw new Error('Bark session is not open')
  }
  return openWalletId
}

async function closeSessionImpl(): Promise<void> {
  openWalletId = null
  openNetwork = null
  try {
    const wasmModule = await getBarkWasm()
    wasmModule.bark_close_session()
  } catch (err) {
    rethrowBarkError(err)
  }
}

async function openBarkWalletFingerprint(
  wasmModule: BitcoinCodexBarkWasm,
  mnemonic: string,
  network: BarkRailNetwork,
  recordEnvelope: string,
  regtestEsploraUrl: string | undefined,
): Promise<string> {
  if (network !== 'regtest') {
    const fingerprint = await wasmModule.bark_open_session(mnemonic, network, recordEnvelope)
    return fingerprint
  }
  if (!isE2eBarkRegtestControlEnabled()) {
    throw new Error('Bark regtest is not enabled')
  }
  const wasmWithRegtest = wasmModule as BitcoinCodexBarkWasm & {
    bark_open_regtest_session: (
      mnemonic: string,
      recordEnvelope: string,
      serverUrl: string,
      esploraUrl: string,
    ) => Promise<string>
  }
  return wasmWithRegtest.bark_open_regtest_session(
    mnemonic,
    recordEnvelope,
    BARK_REGTEST_SERVER_URL,
    regtestEsploraUrl ?? BARK_REGTEST_ESPLORA_URL,
  )
}

async function openSessionImpl(
  params: OpenBarkSessionParams,
): Promise<OpenBarkSessionResult> {
  const network = params.networkMode
  const mnemonic = await requireSecretsProxy().decrypt(params.encryptedMnemonic)
  const deps = encryptedPayloadDeps()
  const recordEnvelope = await readRecordEnvelopeForOpen(deps, params.walletId, network)
  let sessionOpened = false
  const previousWalletId = openWalletId
  const previousNetwork = openNetwork
  // Exit load can write a durable row inside open. The flush hook reads these.
  openWalletId = params.walletId
  openNetwork = network
  try {
    const wasmModule = await getBarkWasm()
    const fingerprint = await openBarkWalletFingerprint(
      wasmModule,
      mnemonic,
      network,
      recordEnvelope,
      params.regtestEsploraUrl,
    )
    if (typeof fingerprint !== 'string' || fingerprint.length === 0) {
      throw new Error('Bark open did not return a fingerprint')
    }
    sessionOpened = true
    const storedReceiveKeyIndex = await readStoredBarkReceiveKeyIndex(
      deps,
      params.walletId,
      network,
    )
    const receiveKeyIndex = await receiveKeyIndexForSessionOpen({
      storedReceiveKeyIndex,
      readLastRevealedKeyIndex: async () =>
        readBarkLastRevealedKeyIndex(await wasmModule.bark_last_revealed_key_index()),
      revealNextReceiveAddress: async () =>
        readBarkRevealedReceiveAddress(await wasmModule.bark_reveal_next_address()),
    })
    const exportedEnvelope = await exportRecordEnvelope()
    const barkAccount = await persistOpenedBarkAccount(
      deps,
      params.walletId,
      network,
      fingerprint,
      receiveKeyIndex,
      exportedEnvelope,
    )
    return {
      fingerprint,
      receiveKeyIndex,
      lastSuccessfulSyncAt: barkAccount.lastSuccessfulSyncAt,
      exitNodeSweepVtxoItems: barkAccount.exitNodeSweepVtxoItems ?? [],
    }
  } catch (err) {
    if (sessionOpened) {
      try {
        await closeSessionImpl()
      } catch {
        // The open error is the one the caller needs.
      }
    } else {
      openWalletId = previousWalletId
      openNetwork = previousNetwork
    }
    rethrowBarkError(err)
  }
}

async function peekReceiveAddressImpl(index: number): Promise<string> {
  if (!isBarkReceiveKeyIndex(index)) {
    throw new Error('Bark receive key index is invalid')
  }
  const wasmModule = await getBarkWasm()
  const address = await wasmModule.bark_peek_receive_address(index)
  if (typeof address !== 'string' || address.length === 0) {
    throw new Error('Bark peek did not return an address')
  }
  return address
}

async function receivePaymentCountImpl(index: number): Promise<number> {
  if (!isBarkReceiveKeyIndex(index)) {
    throw new Error('Bark receive key index is invalid')
  }
  const wasmModule = await getBarkWasm()
  return readBarkReceivePaymentCount(await wasmModule.bark_receive_payment_count(index))
}

async function revealNextReceiveAddressImpl(): Promise<BarkRevealedReceiveAddress> {
  const walletId = requireOpenWalletId()
  return mutateBark(
    walletId,
    async () => {
      const wasmModule = await getBarkWasm()
      return readBarkRevealedReceiveAddress(await wasmModule.bark_reveal_next_address())
    },
    (revealed) => ({ receiveKeyIndex: revealed.index }),
  )
}

async function syncImpl(): Promise<BarkSyncResult> {
  const walletId = requireOpenWalletId()
  return mutateBark(
    walletId,
    async () => {
      const wasmModule = await getBarkWasm()
      const { edited, companion } = await holdBarkEnvelopeUntilCompanionIsStored({
        editEnvelope: () => wasmModule.bark_sync(),
        storeCompanion: () => mergeExitChainNoticeAfterSync(wasmModule, walletId),
        commitEnvelope: () => wasmModule.bark_commit_swept_vtxo_marks(),
        revertEnvelope: () => wasmModule.bark_revert_swept_vtxo_marks(),
        revertFailureWarning:
          'Bark could not restore swept coins after the seizure notice was not stored',
      })
      return {
        lastSuccessfulSyncAt: new Date().toISOString(),
        refreshStatus: readBarkRefreshStatus(edited),
        nextRefresh: companion.nextRefresh,
        exitNodeSweepVtxoItems: companion.exitNodeSweepVtxoItems,
      }
    },
    (result) => ({ lastSuccessfulSyncAt: result.lastSuccessfulSyncAt }),
  )
}

async function mergeExitChainNoticeAfterSync(
  wasmModule: BitcoinCodexBarkWasm,
  walletId: number,
): Promise<{
  nextRefresh: BarkNextRefreshSchedule | null
  exitNodeSweepVtxoItems: BarkExitNodeSweepVtxoItem[]
}> {
  const nextRefresh = readBarkNextRefreshSchedule(await wasmModule.bark_next_refresh_schedule())
  const network = requireOpenNetwork()
  const stored = await readExitChainNoticesFromPayload(encryptedPayloadDeps(), walletId, network)
  const scanned = readBarkExitChainNotices(wasmModule.bark_exit_chain_notices())
  const backfilled = await backfilledExitChainNotices(wasmModule, stored)
  await mergeExitChainNoticeInPayload(encryptedPayloadDeps(), walletId, network, [
    ...scanned,
    ...backfilled,
  ])
  const exitNodeSweepVtxoItems = await readExitChainNoticesFromPayload(
    encryptedPayloadDeps(),
    walletId,
    network,
  )
  return { nextRefresh, exitNodeSweepVtxoItems }
}

async function backfilledExitChainNotices(
  wasmModule: BitcoinCodexBarkWasm,
  stored: readonly BarkExitNodeSweepVtxoItem[],
): Promise<BarkExitNodeSweepVtxoItem[]> {
  const vtxoIds = vtxoIdsMissingSpentOutput(stored)
  if (vtxoIds.length === 0) return []
  try {
    return readBarkExitChainNotices(
      await wasmModule.bark_backfill_exit_chain_notices(JSON.stringify(vtxoIds)),
    )
  } catch (err) {
    console.warn('Bark could not fill in a spent exit output', err)
    return []
  }
}

async function readSpendableBalanceImpl(): Promise<BarkBalanceParts> {
  if (openWalletId == null) {
    throw new Error('Bark session is not open')
  }
  const wasmModule = await getBarkWasm()
  return readBarkBalance(await wasmModule.bark_balance())
}

function requireOpenSession(): void {
  if (openWalletId == null) {
    throw new Error('Bark session is not open')
  }
}

async function estimateBoardOffchainFeeImpl(amountSats: number): Promise<BarkBoardFeeEstimate> {
  if (openWalletId == null) {
    throw new Error('Bark session is not open')
  }
  return estimateBoardOffchainFeeFromWasm(await getBarkWasm(), amountSats)
}

async function prepareBoardFundingImpl(): Promise<BarkPreparedBoardFunding> {
  const walletId = requireOpenWalletId()
  return mutateBark(
    walletId,
    async () => prepareBoardFundingFromWasm(await getBarkWasm()),
    () => ({}),
  )
}

async function boardPsbtImpl(psbtBase64: string): Promise<BarkBoardAccepted> {
  const walletId = requireOpenWalletId()
  return mutateBark(
    walletId,
    async () => boardPsbtFromWasm(await getBarkWasm(), psbtBase64),
    () => ({}),
  )
}

async function historyImpl(): Promise<BarkMovementRow[]> {
  requireOpenSession()
  return historyFromWasm(await getBarkWasm())
}

async function listVtxosImpl(): Promise<BarkVtxoList> {
  requireOpenSession()
  return listVtxosFromWasm(await getBarkWasm())
}

async function listPendingActionsImpl(): Promise<BarkPendingAction[]> {
  requireOpenSession()
  return pendingActionsFromWasm(await getBarkWasm())
}

async function estimateSendOnchainImpl(
  address: string,
  amountSats: number,
): Promise<BarkOffboardFeeEstimate> {
  requireOpenSession()
  return estimateSendOnchainFromWasm(await getBarkWasm(), address, amountSats)
}

async function sendOnchainImpl(address: string, amountSats: number): Promise<string> {
  const walletId = requireOpenWalletId()
  return mutateBark(
    walletId,
    async () => sendOnchainFromWasm(await getBarkWasm(), address, amountSats),
    () => ({}),
  )
}

async function estimateOffboardAllImpl(address: string): Promise<BarkOffboardFeeEstimate> {
  requireOpenSession()
  return estimateOffboardAllFromWasm(await getBarkWasm(), address)
}

async function offboardAllImpl(address: string): Promise<string> {
  const walletId = requireOpenWalletId()
  return mutateBark(
    walletId,
    async () => offboardAllFromWasm(await getBarkWasm(), address),
    () => ({}),
  )
}

async function sendArkoorPaymentImpl(
  params: BarkArkoorSendParams,
): Promise<BarkArkoorSendResult> {
  const walletId = requireOpenWalletId()
  return mutateBark(
    walletId,
    async () => {
      const wasmModule = await getBarkWasm()
      return performBarkArkoorSend(
        barkArkoorSendDepsFromWasm(wasmModule, () => readSpendableBalanceImpl(), () => syncImpl()),
        params,
      )
    },
    () => ({}),
  )
}

async function estimateEmergencyExitImpl(
  vtxoIds: string[],
  feeRateSatPerVb: number,
): Promise<BarkEmergencyExitEstimate> {
  requireOpenSession()
  return estimateEmergencyExitFromWasm(
    await getBarkWasm(),
    vtxoIds,
    feeRateSatPerVb,
  )
}

async function startEmergencyExitImpl(vtxoIds: string[]): Promise<void> {
  const walletId = requireOpenWalletId()
  await mutateBark(
    walletId,
    async () => startEmergencyExitFromWasm(await getBarkWasm(), vtxoIds),
    () => ({}),
  )
}

async function listEmergencyExitsImpl(): Promise<BarkEmergencyExitRow[]> {
  requireOpenSession()
  return listEmergencyExitsFromWasm(await getBarkWasm())
}

async function exitTopologyImpl(vtxoIds: string[]): Promise<BarkExitGraph> {
  requireOpenSession()
  return exitTopologyFromWasm(await getBarkWasm(), vtxoIds)
}

async function progressEmergencyExitsImpl(): Promise<BarkEmergencyExitProgress> {
  const walletId = requireOpenWalletId()
  return mutateBark(
    walletId,
    async () => progressEmergencyExitsFromWasm(await getBarkWasm()),
    () => ({}),
  )
}

async function provideEmergencyExitCpfpImpl(
  exitTxid: string,
  childTxHex: string,
): Promise<void> {
  const walletId = requireOpenWalletId()
  await mutateBark(
    walletId,
    async () =>
      provideEmergencyExitCpfpFromWasm(
        await getBarkWasm(),
        exitTxid,
        childTxHex,
      ),
    () => ({}),
  )
}

async function cancelEmergencyExitImpl(vtxoId: string): Promise<void> {
  const walletId = requireOpenWalletId()
  await mutateBark(
    walletId,
    async () => cancelEmergencyExitFromWasm(await getBarkWasm(), vtxoId),
    () => ({}),
  )
}

async function drainEmergencyExitsImpl(
  address: string,
  feeRateSatPerVb: number,
  excludeVtxoIds: string[],
): Promise<BarkEmergencyExitDrain> {
  const walletId = requireOpenWalletId()
  return mutateBark(
    walletId,
    async () =>
      drainEmergencyExitsFromWasm(
        await getBarkWasm(),
        address,
        feeRateSatPerVb,
        excludeVtxoIds,
      ),
    () => ({}),
  )
}

function requireOpenNetwork(): BarkRailNetwork {
  if (openNetwork == null || openWalletId == null) {
    throw new Error('Bark session is not open')
  }
  return openNetwork
}

async function clearExitChainNoticeImpl(
  kind: BarkExitNodeSweepKind,
  spentOutput?: BarkExitSpentOutput | null,
): Promise<void> {
  const walletId = requireOpenWalletId()
  const network = requireOpenNetwork()
  await clearExitChainNoticeInPayload(encryptedPayloadDeps(), walletId, network, kind, spentOutput)
}

async function readPendingEmergencyClaimImpl(): Promise<PendingEmergencyClaim | null> {
  const walletId = requireOpenWalletId()
  const network = requireOpenNetwork()
  return readPendingEmergencyClaimFromPayload(encryptedPayloadDeps(), walletId, network)
}

async function writePendingEmergencyClaimImpl(
  pending: PendingEmergencyClaim | null,
): Promise<void> {
  const walletId = requireOpenWalletId()
  const network = requireOpenNetwork()
  await writePendingEmergencyClaimToPayload(
    encryptedPayloadDeps(),
    walletId,
    network,
    pending,
  )
}

async function readProceedAutomaticallyImpl(): Promise<boolean> {
  const walletId = requireOpenWalletId()
  const network = requireOpenNetwork()
  return readProceedAutomaticallyFromPayload(encryptedPayloadDeps(), walletId, network)
}

async function writeProceedAutomaticallyImpl(enabled: boolean): Promise<void> {
  const walletId = requireOpenWalletId()
  const network = requireOpenNetwork()
  await writeProceedAutomaticallyToPayload(
    encryptedPayloadDeps(),
    walletId,
    network,
    enabled,
  )
}

async function readEmergencyExitFeePrefsImpl(): Promise<BarkEmergencyExitFeePrefs> {
  const walletId = requireOpenWalletId()
  const network = requireOpenNetwork()
  return readEmergencyExitFeePrefsFromPayload(encryptedPayloadDeps(), walletId, network)
}

async function writeEmergencyExitFeePresetImpl(
  feePreset: BarkEmergencyExitFeePreset,
): Promise<void> {
  const walletId = requireOpenWalletId()
  const network = requireOpenNetwork()
  await writeEmergencyExitFeePresetToPayload(
    encryptedPayloadDeps(),
    walletId,
    network,
    feePreset,
  )
}

async function writeEmergencyExitMaxFeeRateImpl(maxFeeRateSatPerVb: number): Promise<void> {
  const walletId = requireOpenWalletId()
  const network = requireOpenNetwork()
  await writeEmergencyExitMaxFeeRateToPayload(
    encryptedPayloadDeps(),
    walletId,
    network,
    maxFeeRateSatPerVb,
  )
}

async function syncEmergencyExitsImpl(): Promise<BarkEmergencyExitRow[]> {
  const walletId = requireOpenWalletId()
  return mutateBark(
    walletId,
    async () => syncEmergencyExitsFromWasm(await getBarkWasm()),
    () => ({}),
  )
}

async function readRegtestRecordEnvelopeForE2eImpl(walletId: number): Promise<string> {
  return readRegtestRecordEnvelopeForE2e(walletId, (id) =>
    readRecordEnvelopeForOpen(encryptedPayloadDeps(), id, 'regtest'),
  )
}

async function broadcastEmergencyExitClaimImpl(rawTxHex: string): Promise<void> {
  requireOpenSession()
  await broadcastEmergencyExitClaimFromWasm(await getBarkWasm(), rawTxHex)
}

function installBarkSecretsPort(port: MessagePort): void {
  secretsProxy = wrap<SecretsChannelService>(port)
}

const barkService: BarkService = {
  async setEncryptedWalletSecretsHost(host: EncryptedWalletSecretsHost): Promise<void> {
    encryptedWalletSecretsHost = host
  },

  readRegtestRecordEnvelopeForE2e(walletId: number): Promise<string> {
    return callBark(() => readRegtestRecordEnvelopeForE2eImpl(walletId))
  },

  async ping(): Promise<boolean> {
    await getBarkWasm()
    return true
  },

  async openSession(params: OpenBarkSessionParams): Promise<OpenBarkSessionResult> {
    return openSessionImpl(params)
  },

  async closeSession(): Promise<void> {
    await closeSessionImpl()
  },

  peekReceiveAddress(index: number): Promise<string> {
    return callBark(() => peekReceiveAddressImpl(index))
  },

  receivePaymentCount(index: number): Promise<number> {
    return callBark(() => receivePaymentCountImpl(index))
  },

  revealNextReceiveAddress(): Promise<BarkRevealedReceiveAddress> {
    return callBark(() => revealNextReceiveAddressImpl())
  },

  sync(): Promise<BarkSyncResult> {
    return callBark(() => syncImpl())
  },

  readSpendableBalance(): Promise<BarkBalanceParts> {
    return callBark(() => readSpendableBalanceImpl())
  },

  listPendingActions(): Promise<BarkPendingAction[]> {
    return callBark(() => listPendingActionsImpl())
  },

  estimateBoardOffchainFee(amountSats: number): Promise<BarkBoardFeeEstimate> {
    return callBark(() => estimateBoardOffchainFeeImpl(amountSats))
  },

  prepareBoardFunding(): Promise<BarkPreparedBoardFunding> {
    return callBark(() => prepareBoardFundingImpl())
  },

  boardPsbt(psbtBase64: string): Promise<BarkBoardAccepted> {
    return callBark(() => boardPsbtImpl(psbtBase64))
  },

  history(): Promise<BarkMovementRow[]> {
    return callBark(() => historyImpl())
  },

  listVtxos(): Promise<BarkVtxoList> {
    return callBark(() => listVtxosImpl())
  },

  estimateSendOnchain(address: string, amountSats: number): Promise<BarkOffboardFeeEstimate> {
    return callBark(() => estimateSendOnchainImpl(address, amountSats))
  },

  sendOnchain(address: string, amountSats: number): Promise<string> {
    return callBark(() => sendOnchainImpl(address, amountSats))
  },

  estimateOffboardAll(address: string): Promise<BarkOffboardFeeEstimate> {
    return callBark(() => estimateOffboardAllImpl(address))
  },

  offboardAll(address: string): Promise<string> {
    return callBark(() => offboardAllImpl(address))
  },

  sendArkoorPayment(params: BarkArkoorSendParams): Promise<BarkArkoorSendResult> {
    return callBark(() => sendArkoorPaymentImpl(params))
  },

  estimateEmergencyExit(
    vtxoIds: string[],
    feeRateSatPerVb: number,
  ): Promise<BarkEmergencyExitEstimate> {
    return callBark(() => estimateEmergencyExitImpl(vtxoIds, feeRateSatPerVb))
  },

  startEmergencyExit(vtxoIds: string[]): Promise<void> {
    return callBark(() => startEmergencyExitImpl(vtxoIds))
  },

  listEmergencyExits(): Promise<BarkEmergencyExitRow[]> {
    return callBark(() => listEmergencyExitsImpl())
  },

  exitTopology(vtxoIds: string[]): Promise<BarkExitGraph> {
    return callBark(() => exitTopologyImpl(vtxoIds))
  },

  progressEmergencyExits(): Promise<BarkEmergencyExitProgress> {
    return callBark(() => progressEmergencyExitsImpl())
  },

  provideEmergencyExitCpfp(exitTxid: string, childTxHex: string): Promise<void> {
    return callBark(() => provideEmergencyExitCpfpImpl(exitTxid, childTxHex))
  },

  cancelEmergencyExit(vtxoId: string): Promise<void> {
    return callBark(() => cancelEmergencyExitImpl(vtxoId))
  },

  drainEmergencyExits(
    address: string,
    feeRateSatPerVb: number,
    excludeVtxoIds: string[],
  ): Promise<BarkEmergencyExitDrain> {
    return callBark(() => drainEmergencyExitsImpl(address, feeRateSatPerVb, excludeVtxoIds))
  },

  clearExitChainNotice(kind, spentOutput): Promise<void> {
    return callBark(() => clearExitChainNoticeImpl(kind, spentOutput))
  },

  readPendingEmergencyClaim(): Promise<PendingEmergencyClaim | null> {
    return callBark(() => readPendingEmergencyClaimImpl())
  },

  writePendingEmergencyClaim(pending: PendingEmergencyClaim | null): Promise<void> {
    return callBark(() => writePendingEmergencyClaimImpl(pending))
  },

  readProceedAutomatically(): Promise<boolean> {
    return callBark(() => readProceedAutomaticallyImpl())
  },

  writeProceedAutomatically(enabled: boolean): Promise<void> {
    return callBark(() => writeProceedAutomaticallyImpl(enabled))
  },

  readEmergencyExitFeePrefs(): Promise<BarkEmergencyExitFeePrefs> {
    return callBark(() => readEmergencyExitFeePrefsImpl())
  },

  writeEmergencyExitFeePreset(feePreset: BarkEmergencyExitFeePreset): Promise<void> {
    return callBark(() => writeEmergencyExitFeePresetImpl(feePreset))
  },

  writeEmergencyExitMaxFeeRate(maxFeeRateSatPerVb: number): Promise<void> {
    return callBark(() => writeEmergencyExitMaxFeeRateImpl(maxFeeRateSatPerVb))
  },

  syncEmergencyExits(): Promise<BarkEmergencyExitRow[]> {
    return callBark(() => syncEmergencyExitsImpl())
  },

  broadcastEmergencyExitClaim(rawTxHex: string): Promise<void> {
    return callBark(() => broadcastEmergencyExitClaimImpl(rawTxHex))
  },
}

bindPeerPageEndpoint({
  pageService: pageServiceWithoutSecretsPort(barkService),
  installSecretsPort: installBarkSecretsPort,
})
