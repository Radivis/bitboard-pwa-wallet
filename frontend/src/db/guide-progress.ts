import type { Kysely } from 'kysely'
import type { Database } from './schema'

export const INTRODUCTION_GUIDE_ID = 'introduction'

export async function getGuideCompletedAt(
  walletDb: Kysely<Database>,
  guideId: string,
): Promise<string | null> {
  const progressRow = await walletDb
    .selectFrom('guide_progress')
    .select('completed_at')
    .where('guide_id', '=', guideId)
    .executeTakeFirst()
  return progressRow?.completed_at ?? null
}

/**
 * Records completion once. A later call keeps the original `completed_at`.
 * Returns the timestamp that is stored.
 */
export async function completeGuide(
  walletDb: Kysely<Database>,
  guideId: string,
  completedAt: string,
): Promise<string> {
  await walletDb
    .insertInto('guide_progress')
    .values({ guide_id: guideId, completed_at: completedAt })
    .onConflict((conflict) => conflict.column('guide_id').doNothing())
    .execute()

  const storedCompletedAt = await getGuideCompletedAt(walletDb, guideId)
  if (storedCompletedAt == null) {
    throw new Error(`Guide completion was not stored for ${guideId}`)
  }
  return storedCompletedAt
}
