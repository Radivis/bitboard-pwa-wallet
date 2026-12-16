/** Canonical BIP39 phrase: trimmed, single spaces, lowercase. Letter case is not part of the phrase. */
export function normalizeMnemonic(mnemonic: string): string {
  return mnemonic.trim().split(/\s+/).filter(Boolean).join(' ').toLowerCase()
}
