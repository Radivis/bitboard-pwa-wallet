import { describe, expect, it, vi } from 'vitest'
import {
  PUBLIC_PAYLOAD_DESCRIPTORS_DATA_MIGRATION_NAME,
  WALLET_DATA_MIGRATION_ORDER,
} from '@/db/data-migrations/data-migration-names'
import { WALLET_DATA_MIGRATIONS } from '@/db/data-migrations/wallet-data-migration-registry'
import { extractMigrationNameFromErrorMessage } from '@/db/migrations/wallet-migration-failure-report'
import type { EncryptedBlob } from '@/lib/shared/encrypted-blob-types'
import { AddressType, type WalletSecretsPayload } from '@/lib/wallet/wallet-domain-types'
import {
  bdkChangesetJson,
  PUBLIC_SIGNET_ANCHOR_HEIGHT,
  PUBLIC_SIGNET_TIP_HEIGHT,
} from '@/test-utils/bdk-changeset-json-fixtures'
import {
  applyPendingWalletDataMigrationsEncrypted,
  type WalletDataMigrationPayloadDeps,
} from '@/workers/wallet-data-migration-payload'

const payloadBlob: EncryptedBlob = {
  ciphertext: new Uint8Array([1]),
  iv: new Uint8Array([2]),
  salt: new Uint8Array([3]),
  kdfPhc: 'phc',
}

const nextBlob: EncryptedBlob = {
  ciphertext: new Uint8Array([9]),
  iv: new Uint8Array([8]),
  salt: new Uint8Array([7]),
  kdfPhc: 'phc',
}

const publicSignetHistoryChangeset = bdkChangesetJson({
  blockHeights: [0, PUBLIC_SIGNET_ANCHOR_HEIGHT, PUBLIC_SIGNET_TIP_HEIGHT],
  anchorHeights: [PUBLIC_SIGNET_ANCHOR_HEIGHT],
})

function payload(descriptorWallets: WalletSecretsPayload['descriptorWallets']): WalletSecretsPayload {
  return {
    descriptorWallets,
    lightningNwcConnections: [],
    arkadeAccounts: [],
    activeArkadeAccountIdByNetwork: {},
    barkAccounts: [],
  }
}

function descriptorWallet(
  network: WalletSecretsPayload['descriptorWallets'][number]['network'],
  changeSet: string,
): WalletSecretsPayload['descriptorWallets'][number] {
  return {
    network,
    addressType: AddressType.Taproot,
    accountId: 0,
    externalDescriptor: 'tr(xpub.../0/*)',
    internalDescriptor: 'tr(xpub.../1/*)',
    changeSet,
    fullScanDone: false,
  }
}

function depsReturning(plaintext: string): WalletDataMigrationPayloadDeps & {
  encrypt: ReturnType<typeof vi.fn>
} {
  return {
    decrypt: vi.fn(async () => plaintext),
    encrypt: vi.fn(async () => nextBlob),
    toPublicDescriptor: async (descriptor: string) => descriptor,
  }
}

describe('applyPendingWalletDataMigrationsEncrypted', () => {
  it('keeps registry order even when the pending names arrive reversed', async () => {
    const migrationDeps = depsReturning(
      JSON.stringify(
        payload([descriptorWallet('signet', publicSignetHistoryChangeset)]),
      ),
    )

    const encryptedPayload = await applyPendingWalletDataMigrationsEncrypted(migrationDeps, {
      encryptedPayload: payloadBlob,
      historicalSignetOnchainChain: 'mutinynet',
      pendingMigrationNames: [...WALLET_DATA_MIGRATION_ORDER].reverse(),
    })

    expect(encryptedPayload).toBe(nextBlob)
    const migratedPayload = JSON.parse(migrationDeps.encrypt.mock.calls[0][0]) as WalletSecretsPayload
    expect(migratedPayload.descriptorWallets).toEqual([])
  })

  it('throws before decrypt when a pending name is not in the registry', async () => {
    const decrypt = vi.fn()

    await expect(
      applyPendingWalletDataMigrationsEncrypted(
        {
          decrypt,
          encrypt: vi.fn(),
          toPublicDescriptor: async (descriptor: string) => descriptor,
        },
        {
          encryptedPayload: payloadBlob,
          historicalSignetOnchainChain: 'public-signet',
          pendingMigrationNames: ['not-a-real-migration'],
        },
      ),
    ).rejects.toThrow('Unknown wallet data migration "not-a-real-migration"')

    expect(decrypt).not.toHaveBeenCalled()
  })

  it('returns the encrypt result even when the payload JSON is unchanged', async () => {
    const migrationDeps = depsReturning(
      JSON.stringify(payload([descriptorWallet('testnet', '{}')])),
    )

    const encryptedPayload = await applyPendingWalletDataMigrationsEncrypted(migrationDeps, {
      encryptedPayload: payloadBlob,
      historicalSignetOnchainChain: 'public-signet',
      pendingMigrationNames: [...WALLET_DATA_MIGRATION_ORDER],
    })

    expect(encryptedPayload).toBe(nextBlob)
    expect(migrationDeps.encrypt).toHaveBeenCalledTimes(1)
    const migratedPayload = JSON.parse(migrationDeps.encrypt.mock.calls[0][0]) as WalletSecretsPayload
    expect(migratedPayload.descriptorWallets[0].network).toBe('testnet')
  })

  it('re-encrypts when the pending list is empty', async () => {
    const migrationDeps = depsReturning(
      JSON.stringify(payload([descriptorWallet('testnet', '{}')])),
    )

    await applyPendingWalletDataMigrationsEncrypted(migrationDeps, {
      encryptedPayload: payloadBlob,
      historicalSignetOnchainChain: 'public-signet',
      pendingMigrationNames: [],
    })

    expect(migrationDeps.decrypt).toHaveBeenCalledTimes(1)
    expect(migrationDeps.encrypt).toHaveBeenCalledTimes(1)
  })

  it('puts the migration failure reason on the error message', async () => {
    const migrationDeps = depsReturning(
      JSON.stringify(payload([descriptorWallet('testnet', '{}')])),
    )
    migrationDeps.toPublicDescriptor = async () => {
      throw new Error('descriptor conversion failed')
    }

    let migrationError: unknown
    try {
      await applyPendingWalletDataMigrationsEncrypted(migrationDeps, {
        encryptedPayload: payloadBlob,
        historicalSignetOnchainChain: 'public-signet',
        pendingMigrationNames: [...WALLET_DATA_MIGRATION_ORDER],
      })
    } catch (caught) {
      migrationError = caught
    }

    expect(migrationError).toBeInstanceOf(Error)
    const failedMigration = migrationError as Error
    expect(failedMigration.message).toBe(
      `Migration "${PUBLIC_PAYLOAD_DESCRIPTORS_DATA_MIGRATION_NAME}" failed: descriptor conversion failed`,
    )
    expect(extractMigrationNameFromErrorMessage(failedMigration.message)).toBe(
      PUBLIC_PAYLOAD_DESCRIPTORS_DATA_MIGRATION_NAME,
    )
    expect((failedMigration.cause as Error).message).toBe('descriptor conversion failed')
  })

  it('lists migrations in WALLET_DATA_MIGRATION_ORDER', () => {
    expect(WALLET_DATA_MIGRATIONS.map((migration) => migration.name)).toEqual([
      ...WALLET_DATA_MIGRATION_ORDER,
    ])
  })
})
