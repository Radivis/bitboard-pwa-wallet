import { describe, expect, it } from 'vitest'
import {
  DEV_ANNOUNCEMENT_PUBKEY_HEXES,
  PRODUCTION_ANNOUNCEMENT_PUBKEY_HEX,
  announcementPubkeyHexes,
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

  it('keeps every dev pubkey off the production allowlist', () => {
    expect([...DEV_ANNOUNCEMENT_PUBKEY_HEXES]).toEqual([
      'eba423faf373afddccb3363f6a5068a969afce7cab60df692a2f14802573d90c',
      'b7d72a42ae61f491e6cd5b510a6dc991e7e36caabf246995ebb41c15857ce2e6',
      'dd0365560a9326ffa648ae18a9cf8debac7902e9e0a015fe1ec9c8009992b403',
    ])
    for (const pubkey of DEV_ANNOUNCEMENT_PUBKEY_HEXES) {
      expect(isAllowedAnnouncementPubkey(pubkey, false)).toBe(false)
      expect(isAllowedAnnouncementPubkey(pubkey, true)).toBe(true)
    }
    expect(isAllowedAnnouncementPubkey(PRODUCTION_ANNOUNCEMENT_PUBKEY_HEX, true)).toBe(false)
    expect(announcementPubkeyHexes(true)).toEqual(DEV_ANNOUNCEMENT_PUBKEY_HEXES)
    expect(announcementPubkeyHexes(false)).toEqual([PRODUCTION_ANNOUNCEMENT_PUBKEY_HEX])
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

  it('omits the security tag when security notices are off', () => {
    expect(
      productNoticeTagsForSync({
        isDevBuild: false,
        announcementsEnabled: true,
        securityNoticesEnabled: false,
      }),
    ).toEqual(['bitcoin-codex-announcement'])
    expect(
      productNoticeTagsForSync({
        isDevBuild: false,
        announcementsEnabled: false,
        securityNoticesEnabled: false,
      }),
    ).toEqual([])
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
