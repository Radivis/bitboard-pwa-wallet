import { GITHUB_CHANGELOG_URL, GITHUB_REPOSITORY_URL } from '@shared/public-links'

/**
 * Outbound URLs for the landing page (single source of truth).
 *
 * The app origin is not in this map. It depends on the marketing hostname:
 * see `landingAppOrigin`. `blog` and `website` are empty until those surfaces go live.
 */
export const LANDING_PAGE_LINKS = new Map<string, string>([
  ['githubRepository', GITHUB_REPOSITORY_URL],
  ['changelog', GITHUB_CHANGELOG_URL],
  ['blog', ''],
  ['website', ''],
]);

export function landingPageLink(key: string): string {
  return LANDING_PAGE_LINKS.get(key) ?? '';
}
