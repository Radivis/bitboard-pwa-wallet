import { collectTagValues, type NostrTag } from '@/lib/inbox/nostr-tag'

const EVENT_ID_HEX = /^[0-9a-f]{64}$/

export type ProductNoticeCategory = 'security' | 'announcement'

export function classifyProductNotice(
  tags: readonly NostrTag[],
  activeTags: { security: string; announcement: string },
): ProductNoticeCategory | null {
  const tagValues = collectTagValues(tags, 't').map((value) => value.toLowerCase())
  if (tagValues.includes(activeTags.security)) return 'security'
  if (tagValues.includes(activeTags.announcement)) return 'announcement'
  return null
}

/** Event ids named by `e` tags. Relay URL hints on the tag are ignored. */
export function deletionTargetIds(tags: readonly NostrTag[]): string[] {
  const eventIds: string[] = []
  for (const value of collectTagValues(tags, 'e')) {
    const eventId = value.toLowerCase()
    if (!EVENT_ID_HEX.test(eventId)) continue
    eventIds.push(eventId)
  }
  return eventIds
}
