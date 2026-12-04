import { expose } from 'comlink'
import type { HostedPeerSession } from '@/workers/connect-hosted-peer'
import { openHostedPeer } from '@/workers/connect-hosted-peer'
import { hostedPeerLabel, isHostedPeerKind, type HostedPeerKind } from '@/workers/hosted-peer-kind'
import { spawnHostedPeer } from '@/workers/hosted-peer-spawn'
import type { EncryptionService } from './encryption-api'
import {
  createEncryptionServiceSessionApi,
  createSecretsSessionChannelApi,
} from './encryption-secrets-session-api'
import type { EncryptedBlob } from '@/lib/shared/encrypted-blob-types'
import { resolveArgon2CiParamsOrThrow } from '@/lib/shared/argon2-ci-env'
import {
  ARGON2_KDF_PHC_CI,
  ARGON2_KDF_PHC_PRODUCTION,
} from '@/lib/shared/kdf-phc-constants'

const SALT_LENGTH_BYTES = 16
const IV_LENGTH_BYTES = 12

/** CI params are allowed only outside production builds. */
const USE_CI_PARAMS = resolveArgon2CiParamsOrThrow()

let encryptionWasmModule: typeof import('@/wasm-pkg/bitboard_encryption/bitboard_encryption') | null = null

async function getWasm() {
  if (!encryptionWasmModule) {
    encryptionWasmModule = await import('@/wasm-pkg/bitboard_encryption/bitboard_encryption')
  }
  return encryptionWasmModule
}

async function deriveKeyBytes(
  password: string,
  salt: Uint8Array,
  kdfPhc: string,
): Promise<Uint8Array> {
  const wasmModule = await getWasm()
  const key = wasmModule.derive_argon2_key_from_phc(password, salt, kdfPhc)
  return new Uint8Array(key)
}

async function deriveKey(
  password: string,
  salt: Uint8Array,
  kdfPhc: string,
): Promise<CryptoKey> {
  const rawKey = await deriveKeyBytes(password, salt, kdfPhc)
  try {
    return await crypto.subtle.importKey(
      'raw',
      rawKey as BufferSource,
      'AES-GCM',
      false,
      ['encrypt', 'decrypt'],
    )
  } finally {
    const cleared = rawKey as Uint8Array
    cleared.fill(0)
  }
}

async function doEncrypt(password: string, plaintext: string): Promise<EncryptedBlob> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_LENGTH_BYTES))
  const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH_BYTES))
  const kdfPhc = USE_CI_PARAMS ? ARGON2_KDF_PHC_CI : ARGON2_KDF_PHC_PRODUCTION
  const key = await deriveKey(password, salt, kdfPhc)
  const plaintextBytes = new TextEncoder().encode(plaintext)
  const ciphertextBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    plaintextBytes,
  )
  return {
    ciphertext: new Uint8Array(ciphertextBuffer),
    iv,
    salt,
    kdfPhc,
  }
}

async function doDecrypt(password: string, encrypted: EncryptedBlob): Promise<string> {
  const key = await deriveKey(password, encrypted.salt, encrypted.kdfPhc)
  try {
    const plaintextBytes = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: encrypted.iv as unknown as BufferSource },
      key,
      encrypted.ciphertext as unknown as BufferSource,
    )
    return new TextDecoder().decode(plaintextBytes)
  } catch {
    throw new Error('Decryption failed: incorrect password or corrupted data')
  }
}

const sessionApi = createEncryptionServiceSessionApi(doEncrypt, doDecrypt)
const secretsChannelService = createSecretsSessionChannelApi(doEncrypt, doDecrypt)
const hostedPeers = new Map<HostedPeerKind, HostedPeerSession>()

function requireHostedPeerKind(peer: string): HostedPeerKind {
  if (!isHostedPeerKind(peer)) {
    throw new Error(`Unknown peer worker ${peer}`)
  }
  return peer
}

function spawnPeer(peer: HostedPeerKind) {
  const worker = spawnHostedPeer(peer)
  worker.addEventListener('error', (event) => {
    console.error(`[encryption-worker] ${hostedPeerLabel(peer)} worker error:`, event.message, {
      filename: event.filename,
      lineno: event.lineno,
      colno: event.colno,
    })
  })
  return worker
}

function peerSession(peer: HostedPeerKind): HostedPeerSession {
  const session = hostedPeers.get(peer)
  if (session == null) {
    throw new Error(`${hostedPeerLabel(peer)} worker has no page port to reattach`)
  }
  return session
}

const encryptionService: EncryptionService = {
  async attachPeerWorker(peer: HostedPeerKind, pagePort: MessagePort): Promise<void> {
    const hostedPeer = requireHostedPeerKind(peer)
    hostedPeers.get(hostedPeer)?.terminate()
    const session = openHostedPeer({
      peer: hostedPeer,
      pagePort,
      spawn: () => spawnPeer(hostedPeer),
      exposeSecrets: (port) => {
        expose(secretsChannelService, port)
      },
    })
    hostedPeers.set(hostedPeer, session)
    await session.ready
  },

  async reattachPeerWorker(peer: HostedPeerKind): Promise<void> {
    const hostedPeer = requireHostedPeerKind(peer)
    await peerSession(hostedPeer).reattach()
  },

  async terminatePeerWorker(peer: HostedPeerKind): Promise<void> {
    const hostedPeer = requireHostedPeerKind(peer)
    hostedPeers.get(hostedPeer)?.terminate()
    hostedPeers.delete(hostedPeer)
  },

  beginSecretsSession: sessionApi.beginSecretsSession,
  endSecretsSession: sessionApi.endSecretsSession,
  isSecretsSessionActive: sessionApi.isSecretsSessionActive,
  encryptData: sessionApi.encryptData,
  sessionOpensCiphertext: sessionApi.sessionOpensCiphertext,
  findFirstWalletIdWithSameMnemonic: sessionApi.findFirstWalletIdWithSameMnemonic,
  encryptDataWithPassword: sessionApi.encryptDataWithPassword,
  unwrapNearZeroSessionSecret: sessionApi.unwrapNearZeroSessionSecret,
  revealStoredMnemonic: sessionApi.revealStoredMnemonic,
  passwordOpensCiphertext: sessionApi.passwordOpensCiphertext,
  reencryptSplitSecrets: sessionApi.reencryptSplitSecrets,

  async signWalletBackupManifest(
    sqliteBytes: Uint8Array,
    password: string,
    salt: Uint8Array,
    kdfPhc: string,
  ): Promise<string> {
    const wasmModule = await getWasm()
    return wasmModule.sign_wallet_backup_manifest(sqliteBytes, password, salt, kdfPhc)
  },

  async verifyWalletBackupManifest(
    sqliteBytes: Uint8Array,
    password: string,
    manifestJson: string,
  ): Promise<void> {
    const wasmModule = await getWasm()
    wasmModule.verify_wallet_backup_manifest(sqliteBytes, password, manifestJson)
  },
}

expose(encryptionService)
