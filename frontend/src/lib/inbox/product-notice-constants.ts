/**
 * Production author is the Nostr pubkey already linked from Settings → About
 * (`npub1fc3s4…kkpx6`). Dev builds use a different allowlist id so a test note
 * cannot be accepted by a production build. Replace the dev id with a pubkey
 * you can sign for before posting `bitcoin-codex-*-test` notes.
 */

export const PRODUCTION_ANNOUNCEMENT_PUBKEY_HEX =
  '4e230ab30db3024fb6d8b379de15c3ab66748505afa83c3187a15b25c45c7249'

/** sha256("bitcoin-codex-dev-announcement-author"). Not a signing key. */
export const DEV_ANNOUNCEMENT_PUBKEY_HEX =
  '69bd1719cc033fe3695e101e945ac59ae96484de6ff77f3c24d33e90fd4cec5b'

export { PRODUCT_NOTICE_RELAY_URLS } from '@shared/privacy/product-notice-relays'

export const PRODUCTION_SECURITY_TAG = 'bitcoin-codex-security'
export const PRODUCTION_ANNOUNCEMENT_TAG = 'bitcoin-codex-announcement'
export const DEV_SECURITY_TAG = 'bitcoin-codex-security-test'
export const DEV_ANNOUNCEMENT_TAG = 'bitcoin-codex-announcement-test'

export const INBOX_AUTHOR_LABEL = 'Bitcoin Codex'

export const PRIVACY_POLICY_REVISION_ID = '2026-12-product-notices'
export const PRIVACY_POLICY_REVISION_SETTING_KEY = 'privacy_policy_revision_dismissed'

export const KIND1_PAGE_LIMIT = 50
export const KIND1_MAX_PAGES = 3

export function announcementPubkeyHex(isDevBuild: boolean): string {
  return isDevBuild ? DEV_ANNOUNCEMENT_PUBKEY_HEX : PRODUCTION_ANNOUNCEMENT_PUBKEY_HEX
}

export function isAllowedAnnouncementPubkey(pubkey: string, isDevBuild: boolean): boolean {
  return pubkey === announcementPubkeyHex(isDevBuild)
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

export function productNoticeTagsForSync(params: {
  isDevBuild: boolean
  announcementsEnabled: boolean
}): string[] {
  const tagNames = productNoticeTagNames(params.isDevBuild)
  if (!params.announcementsEnabled) return [tagNames.security]
  return [tagNames.security, tagNames.announcement]
}
