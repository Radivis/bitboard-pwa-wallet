export type WasmCryptoErrorPayload = { code: string; message: string }

/** Matches Rust `MSG_NO_ACTIVE_WALLET` in `bitcoin-codex-crypto/src/error.rs`. */
export const NO_ACTIVE_WALLET_WASM_MESSAGE =
  'No active wallet. Call create_wallet or load_wallet first.'

export const WASM_CRYPTO_ERROR_CODE_NO_ACTIVE_WALLET = 'no_active_wallet'

/** Matches Rust `CODE_ESPLORA_NETWORK_MISMATCH` in `bitcoin-codex-crypto/src/error.rs`. */
export const WASM_CRYPTO_ERROR_CODE_ESPLORA_NETWORK_MISMATCH = 'esplora_network_mismatch'

/** Matches Rust `CODE_ESPLORA_CHAIN_MISMATCH` in `bitcoin-codex-crypto/src/error.rs`. */
export const WASM_CRYPTO_ERROR_CODE_ESPLORA_CHAIN_MISMATCH = 'esplora_chain_mismatch'

/** Matches Rust `CODE_SYNC_SUPERSEDED` in `bitcoin-codex-crypto/src/error.rs`. */
export const WASM_CRYPTO_ERROR_CODE_SYNC_SUPERSEDED = 'sync_superseded'

/** Matches Rust `CODE_SIGNING_KEY_MISMATCH` in `bitcoin-codex-crypto/src/error.rs`. */
export const WASM_CRYPTO_ERROR_CODE_SIGNING_KEY_MISMATCH = 'signing_key_mismatch'

/** Thrown by the crypto worker when a sign call runs before any wallet was loaded there. */
export const WASM_CRYPTO_ERROR_CODE_NO_SIGNING_CONTEXT = 'no_signing_context'

export const SIGNING_KEYS_UNAVAILABLE_USER_MESSAGE =
  'The loaded wallet is not ready to sign. Lock and unlock the wallet, then try again.'

const SYNC_SUPERSEDED_MESSAGE =
  'On-chain sync was discarded because the loaded wallet changed'

/** Thrown when an Esplora scan must stop because a different descriptor wallet was loaded. */
export class SyncSupersededError extends Error {
  readonly code = WASM_CRYPTO_ERROR_CODE_SYNC_SUPERSEDED

  constructor() {
    super(SYNC_SUPERSEDED_MESSAGE)
    this.name = 'SyncSupersededError'
  }
}

const SIGNING_KEYS_UNAVAILABLE_CODES: ReadonlySet<string> = new Set([
  WASM_CRYPTO_ERROR_CODE_SIGNING_KEY_MISMATCH,
  WASM_CRYPTO_ERROR_CODE_NO_SIGNING_CONTEXT,
])

/** True when a sign call could not get keys that match the loaded wallet. Nothing was signed. */
export function isSigningKeysUnavailableError(err: unknown): boolean {
  const code = wasmCryptoErrorCode(err)
  return code != null && SIGNING_KEYS_UNAVAILABLE_CODES.has(code)
}

export function isSyncSupersededError(err: unknown): boolean {
  if (err instanceof SyncSupersededError) return true
  return wasmCryptoErrorCode(err) === WASM_CRYPTO_ERROR_CODE_SYNC_SUPERSEDED
}

function isWasmCryptoErrorPayload(value: unknown): value is WasmCryptoErrorPayload {
  if (value == null || typeof value !== 'object') return false
  if (value instanceof Error) return false
  const record = value as Record<string, unknown>
  return typeof record.code === 'string' && typeof record.message === 'string'
}

function parseJsonWasmCryptoErrorPayload(raw: string): WasmCryptoErrorPayload | null {
  try {
    const parsed: unknown = JSON.parse(raw)
    return isWasmCryptoErrorPayload(parsed) ? parsed : null
  } catch {
    return null
  }
}

export function parseWasmCryptoError(err: unknown): WasmCryptoErrorPayload | null {
  if (isWasmCryptoErrorPayload(err)) return err

  if (err instanceof Error) {
    const withCode = err as Error & { code?: unknown }
    if (typeof withCode.code === 'string' && err.message.length > 0) {
      return { code: withCode.code, message: err.message }
    }
    const fromMessage = parseJsonWasmCryptoErrorPayload(err.message)
    if (fromMessage != null) return fromMessage
  }

  return null
}

export function wasmCryptoErrorCode(err: unknown): string | null {
  return parseWasmCryptoError(err)?.code ?? null
}

export function wasmCryptoErrorMessage(err: unknown): string | null {
  return parseWasmCryptoError(err)?.message ?? null
}

/**
 * True when the Esplora server serves the other signet-family network. Full rescan cannot
 * repair this; the Esplora URL in Settings has to change.
 */
export function isEsploraNetworkMismatchError(err: unknown): boolean {
  return wasmCryptoErrorCode(err) === WASM_CRYPTO_ERROR_CODE_ESPLORA_NETWORK_MISMATCH
}

/** True when persisting/exporting without a loaded wallet is expected and safe to ignore. */
export function isBenignNoActiveWalletError(err: unknown): boolean {
  if (wasmCryptoErrorCode(err) === WASM_CRYPTO_ERROR_CODE_NO_ACTIVE_WALLET) {
    return true
  }
  return errorMessageIncludesNoActiveWallet(err)
}

function errorMessageIncludesNoActiveWallet(err: unknown): boolean {
  const message = wasmCryptoErrorMessage(err)
  if (message != null) return message.includes(NO_ACTIVE_WALLET_WASM_MESSAGE)
  if (err instanceof Error) return err.message.includes(NO_ACTIVE_WALLET_WASM_MESSAGE)
  return String(err).includes(NO_ACTIVE_WALLET_WASM_MESSAGE)
}

/**
 * Re-throw a WASM/crypto failure so Comlink preserves `code` on the main thread.
 * wasm-bindgen often throws plain objects; Comlink forwards Error `message` only, not extra fields.
 */
export function rethrowWasmCryptoErrorForComlink(err: unknown): never {
  const payload = parseWasmCryptoError(err)
  if (payload != null) {
    throw new Error(JSON.stringify(payload))
  }
  throw err
}
