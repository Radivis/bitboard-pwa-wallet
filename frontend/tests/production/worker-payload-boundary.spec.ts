import { argon2Sync, createCipheriv, randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import type * as Comlink from 'comlink'
import { ARGON2_KDF_PHC_PRODUCTION } from '../../src/lib/shared/kdf-phc-constants'
import type { EncryptedWalletSecretsHost } from '../../src/lib/wallet/encrypted-wallet-secrets-host'
import type { WalletSecretsPayload } from '../../src/lib/wallet/wallet-domain-types'
import type { EncryptionService } from '../../src/workers/encryption-api'
import type { LightningService } from '../../src/workers/lightning/api'
import { goToWalletTab } from '../e2e/helpers/wallet-nav'
import {
  dismissSetAppPasswordModalIfPresent,
  TEST_MNEMONIC,
  TEST_PASSWORD,
} from '../e2e/helpers/wallet-setup'

const COMLINK_FIXTURE_PATH = '/__fixtures__/comlink.mjs'
const COMLINK_MODULE = fileURLToPath(import.meta.resolve('comlink/dist/esm/comlink.mjs'))
const FIXTURE_WALLET_ID = 101
const PRIVATE_MARKER = 'private-connection-marker-never-sent-to-page'
const FIXTURE_CONNECTION = {
  id: 'public-fixture-id',
  label: 'Fixture Lightning wallet',
  networkMode: 'signet',
  createdAt: '2026-01-01T00:00:00.000Z',
} as const

type WalletFixtureBlob = {
  ciphertext: number[]
  iv: number[]
  salt: number[]
  kdfPhc: string
}

function encryptFixturePayload(): WalletFixtureBlob {
  const fixturePayload: WalletSecretsPayload = {
    descriptorWallets: [],
    lightningNwcConnections: [{
      ...FIXTURE_CONNECTION,
      connectionString: `nostr+walletconnect://${PRIVATE_MARKER}`,
    }],
    arkadeAccounts: [],
    activeArkadeAccountIdByNetwork: {},
    barkAccounts: [],
  }
  const salt = randomBytes(16)
  const iv = randomBytes(12)
  const key = argon2Sync('argon2id', {
    message: TEST_PASSWORD,
    nonce: salt,
    memory: 65_536,
    passes: 3,
    parallelism: 4,
    tagLength: 32,
  })
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(fixturePayload)),
    cipher.final(),
    cipher.getAuthTag(),
  ])
  return {
    ciphertext: [...ciphertext],
    iv: [...iv],
    salt: [...salt],
    kdfPhc: ARGON2_KDF_PHC_PRODUCTION,
  }
}

type ObservedWalletWindow = Window & {
  __observedEncryptionWorker?: Worker
  __encryptionObserverClient?: Comlink.Remote<EncryptionService>
}

async function observeProductionEncryptionWorker(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.Worker = new Proxy(window.Worker, {
      construct(WorkerConstructor, args: ConstructorParameters<typeof Worker>) {
        const worker = new WorkerConstructor(...args)
        const workerPath = new URL(args[0], location.href).pathname
        if (workerPath.startsWith('/assets/encryption.worker-')) {
          (window as ObservedWalletWindow).__observedEncryptionWorker = worker
        }
        return worker
      },
    })
  })
}

// Use the browser's real production encryption worker and a normal hosted rail API port.
// The only substituted dependency is the ciphertext DB host, backed by an inert fixture.
async function readLightningFixture(page: Page, fixtureBlob: WalletFixtureBlob) {
  return page.evaluate(async ({ fixtureBlob, walletId, comlinkPath }) => {
    const comlink: typeof Comlink = await import(comlinkPath)
    const observedWindow = window as ObservedWalletWindow
    const worker = observedWindow.__observedEncryptionWorker
    if (worker == null) throw new Error('Production encryption worker was not created')
    // Keep the observer proxy alive for the lifetime of the page: Comlink's finalizer
    // sends RELEASE, which would otherwise close the app's shared worker endpoint.
    const encryption = (observedWindow.__encryptionObserverClient ??=
      comlink.wrap<EncryptionService>(worker))
    const railChannel = new MessageChannel()
    const cancelChannel = new MessageChannel()
    const publicRailPort = railChannel.port2
    const callbackChannel = new MessageChannel()
    const transcript: { path: string[]; data: string; receivedPorts: number }[] = []
    const hostReads: number[] = []
    const endpoints = [worker, publicRailPort, callbackChannel.port1]
    function observe(event: Event) {
      if (!(event instanceof MessageEvent)) return
      transcript.push({
        path: Array.isArray(event.data?.path) ? event.data.path : [],
        data: JSON.stringify(event.data, (_key, value: unknown) => {
          if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
            return new TextDecoder().decode(value)
          }
          return value
        }) ?? '',
        receivedPorts: event.ports.length,
      })
    }

    for (const endpoint of endpoints) endpoint.addEventListener('message', observe)
    const rail = comlink.wrap<LightningService>(publicRailPort)
    const host: EncryptedWalletSecretsHost = {
      async readEncryptedPayload(requestedWalletId) {
        hostReads.push(requestedWalletId)
        return {
          ciphertext: Uint8Array.from(fixtureBlob.ciphertext),
          iv: Uint8Array.from(fixtureBlob.iv),
          salt: Uint8Array.from(fixtureBlob.salt),
          kdfPhc: fixtureBlob.kdfPhc,
        }
      },
      async updateEncryptedPayload() {
        throw new Error('Fixture host is read-only')
      },
    }
    comlink.expose(host, callbackChannel.port1)
    try {
      const sessionActive = await encryption.isSecretsSessionActive()
      await encryption.attachPeerWorker(
        'lightning',
        comlink.transfer(railChannel.port1, [railChannel.port1]),
        comlink.transfer(cancelChannel.port1, [cancelChannel.port1]),
      )
      // Same Comlink proxy transfer as the production host, with a retained page endpoint
      // so this test can observe inbound callbacks without monkey-patching their contents.
      const proxyHandler = comlink.transferHandlers.get('proxy')
      if (proxyHandler == null) throw new Error('Missing Comlink proxy transfer handler')
      comlink.transferHandlers.set('proxy', {
        canHandle: (value): value is typeof host => value === host || proxyHandler.canHandle(value),
        serialize: (value) => value === host
          ? [callbackChannel.port2, [callbackChannel.port2]]
          : proxyHandler.serialize(value),
        deserialize: proxyHandler.deserialize,
      })
      try {
        await rail.setEncryptedWalletSecretsHost(host)
      } finally {
        comlink.transferHandlers.set('proxy', proxyHandler)
      }

      const result = await rail.loadLightningConnections(walletId).then(
        (connections) => ({ connections }),
        (error: Error) => ({ error: error.message }),
      )
      return { result, sessionActive, hostReads, transcript }
    } finally {
      try {
        await encryption.terminatePeerWorker('lightning')
      } finally {
        for (const endpoint of endpoints) endpoint.removeEventListener('message', observe)
        callbackChannel.port1.close()
        callbackChannel.port2.close()
        publicRailPort.close()
      }
    }
  }, { fixtureBlob, walletId: FIXTURE_WALLET_ID, comlinkPath: COMLINK_FIXTURE_PATH })
}

test('a hosted Lightning worker projects only public data from an encrypted wallet fixture and cannot decrypt after lock', async ({
  page, context, baseURL,
}) => {
  test.setTimeout(60_000)
  await observeProductionEncryptionWorker(page)
  await context.route('**/*', (route) =>
    new URL(route.request().url()).origin === baseURL ? route.fallback() : route.abort(),
  )
  await context.route(`**${COMLINK_FIXTURE_PATH}`, (route) =>
    route.fulfill({ path: COMLINK_MODULE, contentType: 'text/javascript' }),
  )

  const setup = await page.goto('/wallet/setup')
  expect(setup?.headers()['content-security-policy']).toBeTruthy()
  await page.getByRole('button', { name: 'Import Wallet' }).click()
  await dismissSetAppPasswordModalIfPresent(page, TEST_PASSWORD)
  await page.getByLabel('Seed Phrase').fill(TEST_MNEMONIC)
  await expect(page.getByText('Valid mnemonic')).toBeVisible()
  await page.getByRole('button', { name: 'Restore Wallet' }).click()
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()

  const fixtureBlob = encryptFixturePayload()
  const unlocked = await readLightningFixture(page, fixtureBlob)
  expect(unlocked.sessionActive).toBe(true)
  expect(unlocked.result).toEqual({
    connections: [{ ...FIXTURE_CONNECTION, walletId: FIXTURE_WALLET_ID, config: { type: 'nwc' } }],
  })

  await goToWalletTab(page, 'Management')
  await page.getByRole('button', { name: 'Lock Wallet' }).click()
  // The screen hides balances before teardown finishes. Wait for the lock completion
  // notification, then probe the same encryption worker without reloading the document.
  await expect(page.getByText('Wallet locked', { exact: true })).toBeVisible()
  const locked = await readLightningFixture(page, fixtureBlob)
  expect(locked.sessionActive).toBe(false)
  expect(locked.result).toEqual({ error: expect.stringContaining('secrets session is not active') })

  expect(unlocked.transcript.some((message) => message.data.includes(FIXTURE_CONNECTION.id))).toBe(true)
  for (const attempt of [unlocked, locked]) {
    expect(attempt.hostReads).toEqual([FIXTURE_WALLET_ID])
    expect(attempt.transcript.flatMap((message) => message.path)).toEqual(['readEncryptedPayload'])
    expect(attempt.transcript.filter((message) => message.receivedPorts > 0)).toEqual([])
    expect(attempt.transcript.map((message) => message.data).join('\n')).not.toContain(PRIVATE_MARKER)
  }
})
