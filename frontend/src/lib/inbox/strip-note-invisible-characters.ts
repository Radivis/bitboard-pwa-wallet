import pastedInvisibleCodePoints from '@/lib/wallet/pasted-invisible-code-points.json'

/** Stripped from pasted addresses, kept in notice text. */
const NOTE_KEPT_CODE_POINTS = new Set<number>([
  0x0060, // backtick
  0x00ad, // soft hyphen
])

/**
 * Address-paste invisible characters, minus the backtick and the soft hyphen.
 * The shared vector is `pasted-invisible-code-points.json`.
 */
const NOTE_INVISIBLE_CODE_POINTS = new Set(
  pastedInvisibleCodePoints
    .map((hex) => Number.parseInt(hex, 16))
    .filter((codePoint) => !NOTE_KEPT_CODE_POINTS.has(codePoint)),
)

export function stripNoteInvisibleCharacters(value: string): string {
  const keptCharacters: string[] = []
  for (const character of value) {
    const codePoint = character.codePointAt(0)
    if (codePoint != null && NOTE_INVISIBLE_CODE_POINTS.has(codePoint)) continue
    keptCharacters.push(character)
  }
  return keptCharacters.join('')
}
