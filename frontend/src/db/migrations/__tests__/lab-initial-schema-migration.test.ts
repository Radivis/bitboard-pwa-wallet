import { Kysely, SqliteDialect } from 'kysely'
import Database from 'better-sqlite3'
import { afterEach, describe, expect, it } from 'vitest'
import { runLabMigrations } from '../run-lab-migrations'
import {
  LAB_DEFAULT_BLOCK_WEIGHT_UNITS,
  LAB_DEFAULT_MINER_SUBSIDY_SATS,
} from '@/workers/lab-api'

describe('initial lab schema migration', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- lab migrator accepts evolving schema
  let labDb: Kysely<any>

  afterEach(async () => {
    if (labDb) await labDb.destroy()
  })

  it('seeds the parameter preset with the current lab defaults', async () => {
    labDb = new Kysely({ dialect: new SqliteDialect({ database: new Database(':memory:') }) })

    await runLabMigrations(labDb)

    const presetRows = await labDb
      .selectFrom('lab_parameter_presets')
      .select(['block_size', 'miner_subsidy_sats'])
      .execute()
    expect(presetRows).toEqual([
      {
        block_size: LAB_DEFAULT_BLOCK_WEIGHT_UNITS,
        miner_subsidy_sats: LAB_DEFAULT_MINER_SUBSIDY_SATS,
      },
    ])
  })
})
