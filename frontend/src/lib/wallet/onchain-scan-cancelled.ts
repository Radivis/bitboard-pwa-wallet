/** Thrown on the main thread when an abandoned full scan must not continue. */
export const ONCHAIN_SCAN_CANCELLED_MESSAGE = 'On-chain scan cancelled'

export function isOnchainScanCancelledError(error: unknown): boolean {
  return error instanceof Error && error.message === ONCHAIN_SCAN_CANCELLED_MESSAGE
}
