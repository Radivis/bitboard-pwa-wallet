import { base64ToBytes, bytesToBase64 } from '@/lib/shared/base64-bytes'

/** Public wrapper passphrase. It offers no meaningful security. See Near-zero security mode. */
export const NEAR_ZERO_WRAPPER_PASSWORD = '!Near 0 Security!'

/** Random session secret length (bytes) before base64. */
export const NEAR_ZERO_SESSION_SECRET_BYTES = 32

export const NEAR_ZERO_SESSION_SECRET_IS_NOT_A_SECRET =
  'Stored value is not a near-zero session secret'

/** Canonical base64 of exactly 32 bytes, matching `generateRandomSessionSecret`. */
export function encodeNearZeroSessionSecret(bytes: Uint8Array): string {
  if (bytes.length !== NEAR_ZERO_SESSION_SECRET_BYTES) {
    throw new Error(NEAR_ZERO_SESSION_SECRET_IS_NOT_A_SECRET)
  }
  return bytesToBase64(bytes)
}

function decodeBase64OrRejectAsNotASecret(plaintext: string): Uint8Array {
  try {
    return base64ToBytes(plaintext)
  } catch {
    throw new Error(NEAR_ZERO_SESSION_SECRET_IS_NOT_A_SECRET)
  }
}

/**
 * Returns the session secret, or throws when `plaintext` is not one.
 * Payload JSON fails this check, so unwrap cannot return it.
 */
export function assertNearZeroSessionSecret(plaintext: string): string {
  if (!/^[A-Za-z0-9+/]+=$/.test(plaintext)) {
    throw new Error(NEAR_ZERO_SESSION_SECRET_IS_NOT_A_SECRET)
  }
  const bytes = decodeBase64OrRejectAsNotASecret(plaintext)
  if (encodeNearZeroSessionSecret(bytes) !== plaintext) {
    throw new Error(NEAR_ZERO_SESSION_SECRET_IS_NOT_A_SECRET)
  }
  return plaintext
}
