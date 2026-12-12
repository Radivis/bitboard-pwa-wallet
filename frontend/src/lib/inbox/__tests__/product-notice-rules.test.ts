import { describe, expect, it } from 'vitest'
import {
  DEV_ANNOUNCEMENT_PUBKEY_HEX,
  PRODUCTION_ANNOUNCEMENT_PUBKEY_HEX,
  announcementPubkeyHex,
  isAllowedAnnouncementPubkey,
  productNoticeTagsForSync,
} from '@/lib/inbox/product-notice-constants'
import { classifyProductNotice } from '@/lib/inbox/classify-product-notice'
import { stripNoteInvisibleCharacters } from '@/lib/inbox/strip-note-invisible-characters'

describe('product notice constants', () => {
  it('pins the production announcement pubkey', () => {
    expect(PRODUCTION_ANNOUNCEMENT_PUBKEY_HEX).toBe(
      '4e230ab30db3024fb6d8b379de15c3ab66748505afa83c3187a15b25c45c7249',
    )
  })

  it('keeps the dev pubkey off the production allowlist', () => {
    expect(isAllowedAnnouncementPubkey(DEV_ANNOUNCEMENT_PUBKEY_HEX, false)).toBe(false)
    expect(announcementPubkeyHex(true)).toBe(DEV_ANNOUNCEMENT_PUBKEY_HEX)
    expect(announcementPubkeyHex(false)).toBe(PRODUCTION_ANNOUNCEMENT_PUBKEY_HEX)
  })

  it('follows the dev flag and the announcements toggle when choosing tags', () => {
    expect(
      productNoticeTagsForSync({ isDevBuild: false, announcementsEnabled: false }),
    ).toEqual(['bitcoin-codex-security'])
    expect(
      productNoticeTagsForSync({ isDevBuild: false, announcementsEnabled: true }),
    ).toEqual(['bitcoin-codex-security', 'bitcoin-codex-announcement'])
    expect(
      productNoticeTagsForSync({ isDevBuild: true, announcementsEnabled: false }),
    ).toEqual(['bitcoin-codex-security-test'])
    expect(
      productNoticeTagsForSync({ isDevBuild: true, announcementsEnabled: true }),
    ).toEqual(['bitcoin-codex-security-test', 'bitcoin-codex-announcement-test'])
  })
})

describe('classifyProductNotice', () => {
  const productionTags = {
    security: 'bitcoin-codex-security',
    announcement: 'bitcoin-codex-announcement',
  }

  it('treats a double-tagged note as a security notice', () => {
    expect(
      classifyProductNotice(
        [
          ['t', 'bitcoin-codex-security'],
          ['t', 'bitcoin-codex-announcement'],
        ],
        productionTags,
      ),
    ).toBe('security')
  })

  it('drops notes that do not carry an active tag', () => {
    expect(
      classifyProductNotice([['t', 'bitcoin-codex-security-test']], productionTags),
    ).toBeNull()
  })
})

describe('stripNoteInvisibleCharacters', () => {
  it('removes a bidi override and keeps a backtick and a soft hyphen', () => {
    expect(stripNoteInvisibleCharacters('move\u202efunds `here`\u00ad')).toBe('movefunds `here`\u00ad')
  })
})
