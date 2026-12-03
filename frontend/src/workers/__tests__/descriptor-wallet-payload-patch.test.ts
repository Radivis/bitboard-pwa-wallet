import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { EncryptedBlob } from '@/lib/shared/encrypted-blob-types'
import { AddressType, parseWalletPayloadJson } from '@/lib/wallet/wallet-domain-types'
import {
  findOrCreateDescriptorWalletRowEncrypted,
  patchLastSuccessfulEsploraSyncAtEncrypted,
  persistBumperSegwit0SidecarEncrypted,
  toBumperSegwit0RowView,
  type DescriptorWalletPayloadPatchDeps,
} from '@/workers/descriptor-wallet-payload-patch'

function blob(tag: number): EncryptedBlob {
  return {
    ciphertext: new Uint8Array([tag]),
    iv: new Uint8Array([2]),
    salt: new Uint8Array([3]),
    kdfPhc: 'phc',
  }
}

const payloadBlob = blob(1)
const mnemonicBlob = blob(2)

function payloadWithSecrets(): string {
  return JSON.stringify({
    descriptorWallets: [
      {
        network: 'signet',
        addressType: 'segwit',
        accountId: 0,
        externalDescriptor: 'wpkh(public-bumper)',
        internalDescriptor: 'wpkh(public-bumper-int)',
        changeSet: '{"local":{"row":true}}',
        fullScanDone: true,
        lastSuccessfulEsploraSyncAt: '2026-01-01T00:00:00.000Z',
      },
      {
        network: 'signet',
        addressType: 'taproot',
        accountId: 0,
        externalDescriptor: 'tr(public)',
        internalDescriptor: 'tr(public-int)',
        changeSet: '{"local":{"tap":true}}',
        fullScanDone: false,
      },
    ],
    lightningNwcConnections: [
      {
        id: 'nwc-1',
        label: 'Shop',
        networkMode: 'signet',
        connectionString: 'nostr+walletconnect://secret-keep-me',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    arkadeAccounts: [
      {
        id: 'ark-1',
        label: 'ASP',
        networkMode: 'signet',
        operatorUrl: 'https://ark.example',
        operatorSignerPkHex: 'aa',
        createdAt: '2026-01-01T00:00:00.000Z',
        sdkPersistenceJson: '{"vtxos":[1]}',
      },
    ],
    activeArkadeAccountIdByNetwork: { signet: 'ark-1' },
    barkAccounts: [],
  })
}

describe('descriptor-wallet-payload-patch', () => {
  let payloadJson: string
  let encryptedPlaintext: string | undefined
  let encryptCalls: number

  const deps: DescriptorWalletPayloadPatchDeps = {
    decrypt: async (encrypted) => {
      if (encrypted.ciphertext[0] === mnemonicBlob.ciphertext[0]) {
        return 'test mnemonic'
      }
      return payloadJson
    },
    encrypt: async (plaintext) => {
      encryptCalls += 1
      encryptedPlaintext = plaintext
      return blob(9)
    },
  }

  beforeEach(() => {
    payloadJson = payloadWithSecrets()
    encryptedPlaintext = undefined
    encryptCalls = 0
  })

  it('patches one sync timestamp and leaves Lightning and Arkade ciphertext fields', async () => {
    const syncedAtIso = '2026-06-01T12:00:00.000Z'
    const stored = await patchLastSuccessfulEsploraSyncAtEncrypted(deps, {
      encryptedPayload: payloadBlob,
      network: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
      syncedAtIso,
    })

    expect(stored.ciphertext).toEqual(blob(9).ciphertext)
    const written = parseWalletPayloadJson(encryptedPlaintext ?? '')
    expect(written.descriptorWallets[1].lastSuccessfulEsploraSyncAt).toBe(syncedAtIso)
    expect(written.descriptorWallets[0].lastSuccessfulEsploraSyncAt).toBe(
      '2026-01-01T00:00:00.000Z',
    )
    expect(written.lightningNwcConnections[0].connectionString).toBe(
      'nostr+walletconnect://secret-keep-me',
    )
    expect(written.arkadeAccounts[0].sdkPersistenceJson).toBe('{"vtxos":[1]}')
  })

  it('does not encrypt when the timestamp row is missing', async () => {
    await expect(
      patchLastSuccessfulEsploraSyncAtEncrypted(deps, {
        encryptedPayload: payloadBlob,
        network: 'bitcoin',
        addressType: AddressType.Taproot,
        accountId: 0,
        syncedAtIso: '2026-06-01T12:00:00.000Z',
      }),
    ).rejects.toThrow('No descriptor wallet found for bitcoin/taproot/0')
    expect(encryptCalls).toBe(0)
  })

  it('does not encrypt when the timestamp is not ISO-8601', async () => {
    await expect(
      patchLastSuccessfulEsploraSyncAtEncrypted(deps, {
        encryptedPayload: payloadBlob,
        network: 'signet',
        addressType: AddressType.Taproot,
        accountId: 0,
        syncedAtIso: 'not-a-timestamp',
      }),
    ).rejects.toThrow(/Invalid lastSuccessfulEsploraSyncAt/)
    expect(encryptCalls).toBe(0)
  })

  it('returns the existing descriptor row without a new ciphertext', async () => {
    const deriveDescriptorWalletRow = vi.fn()
    const patched = await findOrCreateDescriptorWalletRowEncrypted(
      { ...deps, deriveDescriptorWalletRow },
      {
        encryptedPayload: payloadBlob,
        encryptedMnemonic: mnemonicBlob,
        network: 'signet',
        addressType: AddressType.SegWit,
        accountId: 0,
      },
    )

    expect(patched.encryptedPayloadToStore).toBeNull()
    expect(toBumperSegwit0RowView(patched.descriptorWalletData)).toEqual({
      externalDescriptor: 'wpkh(public-bumper)',
      changeSet: '{"local":{"row":true}}',
      fullScanDone: true,
    })
    expect(patched.descriptorWalletData.internalDescriptor).toBe('wpkh(public-bumper-int)')
    expect(deriveDescriptorWalletRow).not.toHaveBeenCalled()
    expect(encryptCalls).toBe(0)
  })

  it('derives a missing descriptor row and keeps the other payload fields', async () => {
    payloadJson = JSON.stringify({
      ...JSON.parse(payloadWithSecrets()),
      descriptorWallets: JSON.parse(payloadWithSecrets()).descriptorWallets.slice(1),
    })
    const deriveDescriptorWalletRow = vi.fn(async () => ({
      externalDescriptor: 'wpkh(derived)',
      internalDescriptor: 'wpkh(derived-int)',
      changesetJson: '{"local":{"derived":true}}',
    }))

    const patched = await findOrCreateDescriptorWalletRowEncrypted(
      { ...deps, deriveDescriptorWalletRow },
      {
        encryptedPayload: payloadBlob,
        encryptedMnemonic: mnemonicBlob,
        network: 'testnet',
        addressType: AddressType.SegWit,
        accountId: 0,
      },
    )

    expect(deriveDescriptorWalletRow).toHaveBeenCalledWith({
      mnemonic: 'test mnemonic',
      network: 'testnet',
      addressType: AddressType.SegWit,
      accountId: 0,
    })
    expect(toBumperSegwit0RowView(patched.descriptorWalletData)).toEqual({
      externalDescriptor: 'wpkh(derived)',
      changeSet: '{"local":{"derived":true}}',
      fullScanDone: false,
    })
    const written = parseWalletPayloadJson(encryptedPlaintext ?? '')
    expect(written.descriptorWallets).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          network: 'testnet',
          addressType: AddressType.SegWit,
          accountId: 0,
          externalDescriptor: 'wpkh(derived)',
        }),
      ]),
    )
    expect(written.lightningNwcConnections[0].connectionString).toBe(
      'nostr+walletconnect://secret-keep-me',
    )
    expect(written.arkadeAccounts[0].sdkPersistenceJson).toBe('{"vtxos":[1]}')
  })

  it('skips a stale bumper sidecar export', async () => {
    const patched = await persistBumperSegwit0SidecarEncrypted(deps, {
      encryptedPayload: payloadBlob,
      network: 'signet',
      changesetJson: '{"local":{"stale":true}}',
      markFullScanDone: true,
      lastSuccessfulEsploraSyncAt: '2025-01-01T00:00:00.000Z',
    })

    expect(patched).toBeNull()
    expect(encryptCalls).toBe(0)
  })

  it('writes a newer bumper sidecar and leaves the other payload fields', async () => {
    const patched = await persistBumperSegwit0SidecarEncrypted(deps, {
      encryptedPayload: payloadBlob,
      network: 'signet',
      changesetJson: '{"local":{"newer":true}}',
      markFullScanDone: true,
      lastSuccessfulEsploraSyncAt: '2026-09-01T00:00:00.000Z',
    })

    expect(patched).toEqual(blob(9))
    const written = parseWalletPayloadJson(encryptedPlaintext ?? '')
    expect(written.descriptorWallets[0].lastSuccessfulEsploraSyncAt).toBe(
      '2026-09-01T00:00:00.000Z',
    )
    expect(written.descriptorWallets[1].changeSet).toBe('{"local":{"tap":true}}')
    expect(written.lightningNwcConnections[0].connectionString).toBe(
      'nostr+walletconnect://secret-keep-me',
    )
    expect(written.arkadeAccounts[0].sdkPersistenceJson).toBe('{"vtxos":[1]}')
  })

  it('throws when the bumper sidecar row is missing and does not encrypt', async () => {
    payloadJson = JSON.stringify({
      ...JSON.parse(payloadWithSecrets()),
      descriptorWallets: JSON.parse(payloadWithSecrets()).descriptorWallets.slice(1),
    })

    await expect(
      persistBumperSegwit0SidecarEncrypted(deps, {
        encryptedPayload: payloadBlob,
        network: 'signet',
        changesetJson: '{"local":{"newer":true}}',
        markFullScanDone: true,
        lastSuccessfulEsploraSyncAt: '2026-09-01T00:00:00.000Z',
      }),
    ).rejects.toThrow('No descriptor wallet found for signet/segwit/0')
    expect(encryptCalls).toBe(0)
  })
})
