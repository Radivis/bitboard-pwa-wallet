const TWELVE_WORD_MNEMONIC = 12
const TWENTY_FOUR_WORD_MNEMONIC = 24

export const STORED_MNEMONIC_IS_NOT_A_PHRASE =
  'Stored value is not a 12- or 24-word mnemonic'

function isLowercaseWord(word: string): boolean {
  if (word.length === 0) return false
  for (const character of word) {
    if (character < 'a' || character > 'z') return false
  }
  return true
}

/**
 * Returns a normalized mnemonic, or throws when `plaintext` is not one.
 * Payload JSON fails this check, so mnemonic reveal cannot return it.
 */
export function assertRevealableMnemonic(plaintext: string): string {
  const words = plaintext.trim().split(/\s+/).filter(Boolean)
  const wordCountIsSupported =
    words.length === TWELVE_WORD_MNEMONIC || words.length === TWENTY_FOUR_WORD_MNEMONIC
  if (!wordCountIsSupported || words.some((word) => !isLowercaseWord(word))) {
    throw new Error(STORED_MNEMONIC_IS_NOT_A_PHRASE)
  }
  return words.join(' ')
}
