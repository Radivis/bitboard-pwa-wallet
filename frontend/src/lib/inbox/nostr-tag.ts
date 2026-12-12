/**
 * One NIP-01 tag. The first string is the tag name. The rest are its values.
 * An `e` tag keeps the relay hint after the event id.
 */
export type NostrTag = readonly [name: string, ...values: string[]]

/** Drops tags with no name. Event JSON and nostr-tools both hand tags over as string lists. */
export function parseNostrTags(tags: readonly (readonly string[])[]): NostrTag[] {
  const parsedTags: NostrTag[] = []
  for (const tag of tags) {
    const [name, ...values] = tag
    if (name == null || name === '') continue
    parsedTags.push([name, ...values])
  }
  return parsedTags
}

/** First value of each tag with this name. Later values, such as an `e` tag relay hint, are left out. */
export function collectTagValues(tags: readonly NostrTag[], tagName: string): string[] {
  const values: string[] = []
  for (const [name, value] of tags) {
    if (name !== tagName) continue
    if (value == null || value === '') continue
    values.push(value)
  }
  return values
}
