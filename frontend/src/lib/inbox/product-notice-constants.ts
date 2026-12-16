/**
 * Production author is the Nostr pubkey already linked from Settings → About
 * (`npub1fc3s4…kkpx6`). Dev builds trust a separate list so a test note cannot
 * be accepted by a production build. Matching nsecs live outside the repo in
 * `~/.config/bitcoin-codex/dev-announcement-keys/` (`human`, `agent-1`, `agent-2`),
 * so a person and agents can each sign `bitcoin-codex-*-test` notes.
 */

export const PRODUCTION_ANNOUNCEMENT_PUBKEY_HEX =
  '4e230ab30db3024fb6d8b379de15c3ab66748505afa83c3187a15b25c45c7249'

export const DEV_ANNOUNCEMENT_PUBKEY_HEXES = [
  'eba423faf373afddccb3363f6a5068a969afce7cab60df692a2f14802573d90c', // human.nsec
  'b7d72a42ae61f491e6cd5b510a6dc991e7e36caabf246995ebb41c15857ce2e6', // agent-1.nsec
  'dd0365560a9326ffa648ae18a9cf8debac7902e9e0a015fe1ec9c8009992b403', // agent-2.nsec
] as const

export { PRODUCT_NOTICE_RELAY_URLS } from '@shared/privacy/product-notice-relays'

const PRODUCTION_SECURITY_TAG_WORDS = ['bitcoin', 'codex', 'security'] as const
const PRODUCTION_ANNOUNCEMENT_TAG_WORDS = ['bitcoin', 'codex', 'announcement'] as const
const DEV_SECURITY_TAG_WORDS = [...PRODUCTION_SECURITY_TAG_WORDS, 'test'] as const
const DEV_ANNOUNCEMENT_TAG_WORDS = [...PRODUCTION_ANNOUNCEMENT_TAG_WORDS, 'test'] as const

const NOTICE_TAG_WORDS = [
  PRODUCTION_SECURITY_TAG_WORDS,
  PRODUCTION_ANNOUNCEMENT_TAG_WORDS,
  DEV_SECURITY_TAG_WORDS,
  DEV_ANNOUNCEMENT_TAG_WORDS,
] as const

function lowercaseTag(words: readonly string[]): string {
  return words.join('')
}

function pascalCaseTag(words: readonly string[]): string {
  return words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join('')
}

export const PRODUCTION_SECURITY_TAG = lowercaseTag(PRODUCTION_SECURITY_TAG_WORDS)
export const PRODUCTION_ANNOUNCEMENT_TAG = lowercaseTag(PRODUCTION_ANNOUNCEMENT_TAG_WORDS)
export const DEV_SECURITY_TAG = lowercaseTag(DEV_SECURITY_TAG_WORDS)
export const DEV_ANNOUNCEMENT_TAG = lowercaseTag(DEV_ANNOUNCEMENT_TAG_WORDS)

export const INBOX_AUTHOR_LABEL = 'Bitcoin Codex'

export const PRIVACY_POLICY_REVISION_ID = '2026-12-esplora-fallback-lnurl'
export const PRIVACY_POLICY_REVISION_SETTING_KEY = 'privacy_policy_revision_dismissed'

export const KIND1_PAGE_LIMIT = 50
export const KIND1_MAX_PAGES = 3

export function announcementPubkeyHexes(isDevBuild: boolean): readonly string[] {
  return isDevBuild ? DEV_ANNOUNCEMENT_PUBKEY_HEXES : [PRODUCTION_ANNOUNCEMENT_PUBKEY_HEX]
}

export function isAllowedAnnouncementPubkey(pubkey: string, isDevBuild: boolean): boolean {
  return announcementPubkeyHexes(isDevBuild).includes(pubkey)
}

export function productNoticeTagNames(isDevBuild: boolean): {
  security: string
  announcement: string
} {
  if (isDevBuild) {
    return { security: DEV_SECURITY_TAG, announcement: DEV_ANNOUNCEMENT_TAG }
  }
  return {
    security: PRODUCTION_SECURITY_TAG,
    announcement: PRODUCTION_ANNOUNCEMENT_TAG,
  }
}

/**
 * Exact `t` values for one relay filter. Relays compare tag text as written.
 * Lowercase matches clients that normalize hashtags. PascalCase matches clients
 * that keep the typed hashtag, such as Primal Web (`BitcoinCodexSecurity`).
 */
export function relayTagSpellings(canonicalTag: string): readonly string[] {
  const words = NOTICE_TAG_WORDS.find((candidate) => lowercaseTag(candidate) === canonicalTag)
  if (words == null) return [canonicalTag]
  const lowercase = lowercaseTag(words)
  const pascalCase = pascalCaseTag(words)
  return lowercase === pascalCase ? [lowercase] : [lowercase, pascalCase]
}

/**
 * One tag per query, security first. An omitted security flag means on, matching
 * the settings default, so a caller that only knows about announcements still
 * fetches security notices.
 */
export function productNoticeTagsForSync(params: {
  isDevBuild: boolean
  announcementsEnabled: boolean
  securityNoticesEnabled?: boolean
}): string[] {
  const tagNames = productNoticeTagNames(params.isDevBuild)
  const securityNoticesEnabled = params.securityNoticesEnabled !== false
  const tags: string[] = []
  if (securityNoticesEnabled) tags.push(tagNames.security)
  if (params.announcementsEnabled) tags.push(tagNames.announcement)
  return tags
}
