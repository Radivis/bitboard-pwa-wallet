import type { EncryptedBlob } from '@/lib/shared/encrypted-blob-types'
import {
  BUMPER_ACCOUNT_ID,
  BUMPER_ADDRESS_TYPE,
  bumperSidecarExportIsNewerThanRow,
} from '@/lib/wallet/bumper-segwit0-policy'
import { applyLastSuccessfulEsploraSyncAtToPayload } from '@/lib/wallet/esplora-sync-timestamp-patch'
import {
  assertIso8601LastSuccessfulEsploraSyncAt,
  parseWalletPayloadJson,
  type AddressType,
  type BitcoinNetwork,
  type DescriptorWalletData,
  type WalletSecretsPayload,
} from '@/lib/wallet/wallet-domain-types'
import type {
  BumperSegwit0PatchResult,
  BumperSegwit0RowView,
  EnsureBumperSegwit0RowParams,
  PatchLastSuccessfulEsploraSyncAtParams,
  PersistBumperSegwit0SidecarParams,
} from '@/workers/crypto-api'

export type DescriptorWalletPayloadPatchDeps = {
  decrypt: (encrypted: EncryptedBlob) => Promise<string>
  encrypt: (plaintext: string) => Promise<EncryptedBlob>
}

/** Same WASM export as `findOrCreateDescriptorWalletRow` with `create_wallet_without_activating`. */
export type DeriveDescriptorWalletRow = (params: {
  mnemonic: string
  network: BitcoinNetwork
  addressType: AddressType
  accountId: number
}) => Promise<{
  externalDescriptor: string
  internalDescriptor: string
  changesetJson: string
}>

function findDescriptorWallet(params: {
  payload: WalletSecretsPayload
  network: BitcoinNetwork
  addressType: AddressType
  accountId: number
}): DescriptorWalletData | undefined {
  const { payload, network, addressType, accountId } = params
  return payload.descriptorWallets.find(
    (descriptorWallet) =>
      descriptorWallet.network === network &&
      descriptorWallet.addressType === addressType &&
      descriptorWallet.accountId === accountId,
  )
}

function missingDescriptorWalletError(
  network: BitcoinNetwork,
  addressType: AddressType,
  accountId: number,
): Error {
  return new Error(`No descriptor wallet found for ${network}/${addressType}/${accountId}`)
}

function bumperRowView(descriptorWallet: DescriptorWalletData): BumperSegwit0RowView {
  return {
    externalDescriptor: descriptorWallet.externalDescriptor,
    changeSet: descriptorWallet.changeSet,
    fullScanDone: descriptorWallet.fullScanDone,
  }
}

/** Changeset, full-scan flag, and optional sync timestamp for one already-found row. */
export function applyDescriptorWalletChangesetFields(
  descriptorWallet: DescriptorWalletData,
  patch: {
    changesetJson: string
    markFullScanDone?: boolean
    lastSuccessfulEsploraSyncAt?: string
  },
): void {
  descriptorWallet.changeSet = patch.changesetJson
  if (patch.markFullScanDone) {
    descriptorWallet.fullScanDone = true
  }
  if (patch.lastSuccessfulEsploraSyncAt != null) {
    assertIso8601LastSuccessfulEsploraSyncAt(patch.lastSuccessfulEsploraSyncAt)
    descriptorWallet.lastSuccessfulEsploraSyncAt = patch.lastSuccessfulEsploraSyncAt
  }
}

/**
 * Writes `lastSuccessfulEsploraSyncAt` for one descriptor wallet.
 * Throws when that row is missing, and does not encrypt in that case.
 */
export async function patchLastSuccessfulEsploraSyncAtEncrypted(
  deps: DescriptorWalletPayloadPatchDeps,
  params: PatchLastSuccessfulEsploraSyncAtParams,
): Promise<EncryptedBlob> {
  const plaintext = await deps.decrypt(params.encryptedPayload)
  const payload = parseWalletPayloadJson(plaintext)
  const descriptorWallet = findDescriptorWallet({
    payload,
    network: params.network,
    addressType: params.addressType,
    accountId: params.accountId,
  })
  if (!descriptorWallet) {
    throw missingDescriptorWalletError(params.network, params.addressType, params.accountId)
  }
  const nextPayload = applyLastSuccessfulEsploraSyncAtToPayload(payload, {
    network: params.network,
    addressType: params.addressType,
    accountId: params.accountId,
    syncedAtIso: params.syncedAtIso,
  })
  return deps.encrypt(JSON.stringify(nextPayload))
}

/**
 * Finds the SegWit v0 bumper row, or derives it without replacing ACTIVE_WALLET.
 * An existing row returns no new ciphertext.
 */
export async function ensureBumperSegwit0RowEncrypted(
  deps: DescriptorWalletPayloadPatchDeps & {
    deriveDescriptorWalletRow: DeriveDescriptorWalletRow
  },
  params: EnsureBumperSegwit0RowParams,
): Promise<BumperSegwit0PatchResult> {
  const plaintext = await deps.decrypt(params.encryptedPayload)
  const payload = parseWalletPayloadJson(plaintext)
  const existing = findDescriptorWallet({
    payload,
    network: params.network,
    addressType: BUMPER_ADDRESS_TYPE,
    accountId: BUMPER_ACCOUNT_ID,
  })
  if (existing) {
    return { encryptedPayloadToStore: null, bumperRow: bumperRowView(existing) }
  }

  const derived = await deriveMissingBumperRow(deps, params.encryptedMnemonic, params.network)
  const descriptorWallet: DescriptorWalletData = {
    network: params.network,
    addressType: BUMPER_ADDRESS_TYPE,
    accountId: BUMPER_ACCOUNT_ID,
    externalDescriptor: derived.externalDescriptor,
    internalDescriptor: derived.internalDescriptor,
    changeSet: derived.changesetJson,
    fullScanDone: false,
  }
  payload.descriptorWallets.push(descriptorWallet)
  return {
    encryptedPayloadToStore: await deps.encrypt(JSON.stringify(payload)),
    bumperRow: bumperRowView(descriptorWallet),
  }
}

async function deriveMissingBumperRow(
  deps: DescriptorWalletPayloadPatchDeps & {
    deriveDescriptorWalletRow: DeriveDescriptorWalletRow
  },
  encryptedMnemonic: EncryptedBlob,
  network: BitcoinNetwork,
): Promise<{
  externalDescriptor: string
  internalDescriptor: string
  changesetJson: string
}> {
  const mnemonicPlaintext = await deps.decrypt(encryptedMnemonic)
  return deps.deriveDescriptorWalletRow({
    mnemonic: mnemonicPlaintext,
    network,
    addressType: BUMPER_ADDRESS_TYPE,
    accountId: BUMPER_ACCOUNT_ID,
  })
}

/**
 * Writes a newer SegWit v0 sidecar export. A row that is already current returns no ciphertext.
 * A missing row throws, matching the changeset writer.
 */
export async function persistBumperSegwit0SidecarEncrypted(
  deps: DescriptorWalletPayloadPatchDeps,
  params: PersistBumperSegwit0SidecarParams,
): Promise<BumperSegwit0PatchResult> {
  const plaintext = await deps.decrypt(params.encryptedPayload)
  const payload = parseWalletPayloadJson(plaintext)
  const descriptorWallet = findDescriptorWallet({
    payload,
    network: params.network,
    addressType: BUMPER_ADDRESS_TYPE,
    accountId: BUMPER_ACCOUNT_ID,
  })
  if (!descriptorWallet) {
    throw missingDescriptorWalletError(params.network, BUMPER_ADDRESS_TYPE, BUMPER_ACCOUNT_ID)
  }
  if (
    !bumperSidecarExportIsNewerThanRow({
      exportSyncedAt: params.lastSuccessfulEsploraSyncAt,
      exportChangesetJson: params.changesetJson,
      rowLastSuccessfulEsploraSyncAt: descriptorWallet.lastSuccessfulEsploraSyncAt,
      rowChangesetJson: descriptorWallet.changeSet,
    })
  ) {
    return { encryptedPayloadToStore: null, bumperRow: bumperRowView(descriptorWallet) }
  }
  applyDescriptorWalletChangesetFields(descriptorWallet, {
    changesetJson: params.changesetJson,
    markFullScanDone: params.markFullScanDone,
    lastSuccessfulEsploraSyncAt: params.lastSuccessfulEsploraSyncAt,
  })
  return {
    encryptedPayloadToStore: await deps.encrypt(JSON.stringify(payload)),
    bumperRow: bumperRowView(descriptorWallet),
  }
}
