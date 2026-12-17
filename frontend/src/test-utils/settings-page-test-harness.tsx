/**
 * Settings route test mocks. Import this module before `@/pages/settings/*` in route tests
 * so `vi.mock` registrations run before the page under test is loaded.
 */
import type { ReactNode } from 'react'
import { vi } from 'vitest'
import {
  DEFAULT_PERIODIC_SYNC_INTERVAL_SECONDS,
  MAX_PERIODIC_SYNC_INTERVAL_SECONDS,
  MIN_PERIODIC_SYNC_INTERVAL_SECONDS,
} from '@/lib/wallet/periodic-sync/periodic-sync-constants'

function clampIntervalSecondsForTests(seconds: number): number {
  return Math.min(
    MAX_PERIODIC_SYNC_INTERVAL_SECONDS,
    Math.max(MIN_PERIODIC_SYNC_INTERVAL_SECONDS, Math.round(seconds)),
  )
}

/** Mutable feature flags for settings page tests. */
export const featureStoreState = {
  isLightningEnabled: false,
  isMainnetAccessEnabled: false,
  isRegtestModeEnabled: false,
  isSegwitAddressesEnabled: false,
  isUtxoSelectionEnabled: false,
  isArkadeEnabled: false,
  isBarkEnabled: false,
  isPeriodicSyncEnabled: false,
  isSecurityNoticesEnabled: true,
  isAnnouncementsEnabled: false,
  setIsLightningEnabled: vi.fn(),
  setIsMainnetAccessEnabled: vi.fn(),
  setIsRegtestModeEnabled: vi.fn(),
  setIsSegwitAddressesEnabled: vi.fn(),
  setIsUtxoSelectionEnabled: vi.fn(),
  setIsArkadeEnabled: vi.fn(),
  setIsBarkEnabled: vi.fn(),
  setIsPeriodicSyncEnabled: vi.fn(),
  setIsSecurityNoticesEnabled: vi.fn(),
  setIsAnnouncementsEnabled: vi.fn(),
}

const defaultPeriodicSyncRails = {
  onchain: { isEnabled: true, intervalSeconds: DEFAULT_PERIODIC_SYNC_INTERVAL_SECONDS },
  lightning: { isEnabled: true, intervalSeconds: DEFAULT_PERIODIC_SYNC_INTERVAL_SECONDS },
  arkade: { isEnabled: true, intervalSeconds: DEFAULT_PERIODIC_SYNC_INTERVAL_SECONDS },
  bark: { isEnabled: true, intervalSeconds: DEFAULT_PERIODIC_SYNC_INTERVAL_SECONDS },
}

/** Mutable periodic sync settings for settings page tests. */
export const periodicSyncStoreState = {
  rails: { ...defaultPeriodicSyncRails },
  setRailPeriodicSyncEnabled: vi.fn(),
  setRailPeriodicSyncIntervalSeconds: vi.fn(),
}

export const mockTerminateWorker = vi.fn()
export const mockExportChangeset = vi.fn().mockRejectedValue(
  new Error('No active wallet. Call create_wallet or load_wallet first.'),
)
export const mockLoadWallet = vi.fn().mockResolvedValue(true)
export const mockSyncWallet = vi.fn().mockResolvedValue({ balance: {}, changesetJson: '{}' })
export const mockGetBalance = vi.fn().mockResolvedValue({
  confirmedSats: 0,
  trustedPendingSats: 0,
  untrustedPendingSats: 0,
  immatureSats: 0,
  totalSats: 0,
})
export const mockGetTransactionList = vi.fn().mockResolvedValue([])
export const mockGetCurrentAddress = vi.fn().mockResolvedValue('tb1qcurrent')
export const mockLockWallet = vi.fn()
export const mockClearSession = vi.fn()

export const cryptoStoreState = {
  get terminateWorker() {
    return mockTerminateWorker
  },
  get exportChangeset() {
    return mockExportChangeset
  },
  get loadWallet() {
    return mockLoadWallet
  },
  get syncWallet() {
    return mockSyncWallet
  },
  get getBalance() {
    return mockGetBalance
  },
  get getTransactionList() {
    return mockGetTransactionList
  },
  get getCurrentAddress() {
    return mockGetCurrentAddress
  },
  lockAndPurgeSensitiveRuntimeState: async () => {
    mockLockWallet()
    mockTerminateWorker()
    mockClearSession()
  },
}

export let walletStoreState: Record<string, unknown> = {}
export const mockSetNetworkMode = vi.fn()
export const mockSetAddressType = vi.fn()
export const mockSetCurrentAddress = vi.fn()
export const mockCommitLoadedDescriptorWallet = vi.fn()

export const nearZeroSecurityState = { active: false }

export const mockSetThemeMode = vi.fn()

export const mockWalletsState: {
  data: { walletId: number; name: string; createdAt: string }[]
} = {
  data: [],
}

export const mockLoadDescriptorWalletAndSync = vi.fn().mockResolvedValue(undefined)
export const mockLoadDescriptorWalletWithoutSync = vi.fn().mockResolvedValue(undefined)

export const mockResolveDescriptorWallet = vi.fn().mockResolvedValue({
  network: 'signet',
  addressType: 'taproot',
  accountId: 0,
  externalDescriptor: 'ext',
  internalDescriptor: 'int',
  changeSet: '{}',
  fullScanDone: false,
})
export const mockUpdateDescriptorWalletChangeset = vi.fn().mockResolvedValue(undefined)
export const mockCloseArkadeSession = vi.fn().mockResolvedValue(undefined)
export const mockRefreshArkadeSessionAfterNetworkSwitch = vi.fn().mockResolvedValue(undefined)
export const mockTryLoadNearZeroSessionIntoMemory = vi.fn().mockResolvedValue(false)

/** Mocked sonner toast — import this in settings tests instead of `sonner` directly. */
export const toast = {
  info: vi.fn(),
  error: vi.fn(),
  success: vi.fn(),
  message: vi.fn(),
}

export const requestProductNoticeSync = vi.fn()

vi.mock('@/lib/inbox/request-product-notice-sync', () => ({
  requestProductNoticeSync,
}))

vi.mock('sonner', () => ({
  toast,
}))

vi.mock('@/stores/featureStore', () => ({
  useFeatureStore: Object.assign(
    (selector: (s: typeof featureStoreState) => unknown) =>
      selector(featureStoreState),
    { getState: () => featureStoreState },
  ),
}))

vi.mock('@/stores/periodicSyncStore', () => ({
  usePeriodicSyncStore: Object.assign(
    (selector: (s: typeof periodicSyncStoreState) => unknown) =>
      selector(periodicSyncStoreState),
    { getState: () => periodicSyncStoreState },
  ),
  clampIntervalSeconds: clampIntervalSecondsForTests,
}))

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    createFileRoute: (_path: string) => (options: Record<string, unknown>) => ({
      options,
    }),
    useNavigate: () => vi.fn(),
    useSearch: () => ({}),
    Link: ({
      children,
      to,
      className,
    }: {
      children: ReactNode
      to: string
      className?: string
    }) => (
      <a href={to} className={className}>
        {children}
      </a>
    ),
  }
})

vi.mock('@/stores/cryptoStore', () => ({
  useCryptoStore: Object.assign(
    (selector: (s: Record<string, unknown>) => unknown) =>
      selector(cryptoStoreState),
    { getState: () => cryptoStoreState },
  ),
}))

vi.mock('@/stores/walletStore', async () => {
  const { AddressType } = await import('@/lib/wallet/wallet-domain-types')
  return {
    AddressType,
    useWalletStore: Object.assign(
      (selector: (s: Record<string, unknown>) => unknown) =>
        selector(walletStoreState),
      { getState: () => walletStoreState },
    ),
    NETWORK_LABELS: {
      lab: 'Labnet',
      regtest: 'Regtest',
      signet: 'Signet',
      mutinynet: 'Mutinynet',
      testnet: 'Testnet',
      mainnet: 'Mainnet',
    },
    getDescriptorWalletLabel: (network: string, addressType: string) =>
      `${network} ${addressType}`,
    selectCommittedNetworkMode: (s: {
      loadedDescriptorWallet: { networkMode: string } | null
      networkMode: string
    }) => s.loadedDescriptorWallet?.networkMode ?? s.networkMode,
    selectCommittedAddressType: (s: {
      loadedDescriptorWallet: { addressType: string } | null
      addressType: string
    }) => s.loadedDescriptorWallet?.addressType ?? s.addressType,
    getCommittedNetworkMode: () => {
      const walletState = walletStoreState as {
        loadedDescriptorWallet: { networkMode: string } | null
        networkMode: string
      }
      return walletState.loadedDescriptorWallet?.networkMode ?? walletState.networkMode
    },
    selectCommittedAccountId: (s: {
      loadedDescriptorWallet: { accountId: number } | null
      accountId: number
    }) => s.loadedDescriptorWallet?.accountId ?? s.accountId,
  }
})

vi.mock('@/stores/sessionStore', () => ({
  clearLegacySessionState: mockClearSession,
  clearAutoLockTimer: vi.fn(),
}))

vi.mock('@/stores/nearZeroSecurityStore', () => ({
  useNearZeroSecurityStore: Object.assign(
    (selector: (s: typeof nearZeroSecurityState) => unknown) =>
      selector(nearZeroSecurityState),
    {
      getState: () => nearZeroSecurityState,
      subscribe: () => () => {},
    },
  ),
}))

vi.mock('@/db/opfs/opfs-root-file', () => ({
  opfsRootFileExists: vi.fn().mockResolvedValue(false),
  readBlobFromOpfsRootIfExists: vi.fn(),
  readTextFileFromOpfsRootIfExists: vi.fn(),
  triggerBrowserSaveLocalBlob: vi.fn(),
}))

vi.mock('@/lib/esplora/mainnet-onchain-balance-probe', () => ({
  listWalletsWithPositiveMainnetOnChainBalance: vi.fn().mockResolvedValue([]),
}))

vi.mock('@/db/opfs/wipe-all-app-data-opfs-and-reload', () => ({
  wipeAllAppDataOpfsAndReload: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/db/wallet-no-mnemonic-backup', () => ({
  anyWalletHasNoMnemonicBackupFlag: vi.fn().mockResolvedValue(false),
}))

vi.mock('@/stores/themeStore', () => ({
  useThemeStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({ themeMode: 'system', setThemeMode: mockSetThemeMode }),
}))

vi.mock('@/db/storage-adapter', () => ({
  sqliteStorage: {
    getItem: async () => null,
    setItem: async () => undefined,
    removeItem: async () => undefined,
  },
}))

vi.mock('@/db/database', () => ({
  getDatabase: vi.fn(),
  ensureSchemaAndDataMigrated: vi.fn().mockResolvedValue(undefined),
  isWalletDatabaseTeardownBlockedError: (error: unknown) =>
    error instanceof Error && error.message === 'Wallet database access blocked during teardown',
}))

vi.mock('@/db/hooks', () => ({
  useWallets: () => ({ data: mockWalletsState.data }),
}))

vi.mock('@/db/near-zero-security', () => ({
  tryLoadNearZeroSessionIntoMemory: (...args: unknown[]) =>
    mockTryLoadNearZeroSessionIntoMemory(...args),
}))

vi.mock('@/db/wallet-persistence', async () => {
  const { TEST_ENCRYPTED_MNEMONIC } = await import('@/test-utils/signing-load-mocks')
  return {
    getWalletSecretsEncrypted: vi.fn(async () => ({
      mnemonic: TEST_ENCRYPTED_MNEMONIC,
      payload: TEST_ENCRYPTED_MNEMONIC,
    })),
  }
})

vi.mock('@/lib/wallet/bitcoin-utils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/wallet/bitcoin-utils')>()
  return {
    ...actual,
    getEsploraUrl: () => 'http://localhost:3002',
  }
})

vi.mock('@/lib/esplora/esplora-fallback-settings', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/esplora/esplora-fallback-settings')>()
  return {
    ...actual,
    loadEsploraFallbackPreference: vi.fn(async () => ({ url: null, enabled: false })),
    saveEsploraEndpointData: vi.fn(async () => ({
      primaryUrl: null,
      fallbackUrl: null,
      useFallback: false,
    })),
  }
})

vi.mock('@/lib/wallet/wallet-utils', () => ({
  saveCustomEsploraUrl: vi.fn().mockResolvedValue(undefined),
  deleteCustomEsploraUrl: vi.fn().mockResolvedValue(undefined),
  loadCustomEsploraUrl: vi.fn().mockResolvedValue(null),
  syncActiveWalletAndUpdateState: vi.fn().mockResolvedValue(undefined),
  syncLoadedDescriptorWalletWithEsplora: vi.fn().mockResolvedValue('completed'),
  runIncrementalDashboardWalletSync: vi.fn().mockResolvedValue(undefined),
  loadDescriptorWalletAndSync: mockLoadDescriptorWalletAndSync,
  loadDescriptorWalletWithoutSync: mockLoadDescriptorWalletWithoutSync,
  loadWalletHandlingPersistedChainMismatch: vi.fn(
    async (
      loadWallet: (params: Record<string, unknown>) => Promise<boolean>,
      params: Record<string, unknown>,
    ) => {
      await loadWallet(params)
      return { usedEmptyChainFallback: false }
    },
  ),
}))

vi.mock('@/lib/wallet/descriptor-wallet-manager', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/wallet/descriptor-wallet-manager')>()
  return {
    ...actual,
    resolveDescriptorWallet: mockResolveDescriptorWallet,
    updateDescriptorWalletChangeset: mockUpdateDescriptorWalletChangeset,
  }
})

vi.mock('@/lib/arkade/arkade-session-service', () => ({
  abortArkadeSessionForNetworkSwitch: mockCloseArkadeSession,
  abortArkadeSessionForFactoryReset: mockCloseArkadeSession,
  closeArkadeSession: mockCloseArkadeSession,
  refreshArkadeSessionAfterNetworkSwitch: mockRefreshArkadeSessionAfterNetworkSwitch,
}))

vi.mock('@/components/MnemonicGrid', () => ({
  MnemonicGrid: ({ words }: { words: string[] }) => (
    <div data-testid="mnemonic-grid">{words.join(' ')}</div>
  ),
}))

vi.mock('@/components/ConfirmationDialog', () => ({
  ConfirmationDialog: ({
    open,
    onConfirm,
    onCancel,
    title,
  }: {
    open: boolean
    onConfirm: () => void
    onCancel: () => void
    title: string
  }) =>
    open ? (
      <div data-testid="confirmation-dialog">
        <span>{title}</span>
        <button onClick={onConfirm}>Confirm</button>
        <button onClick={onCancel}>Cancel</button>
      </div>
    ) : null,
}))

vi.mock('@/hooks/useFiatProviderSupportedCurrenciesQuery', () => ({
  useFiatProviderSupportedCurrenciesQuery: () => ({
    data: {
      codes: ['EUR', 'GBP', 'USD'],
      krakenPairByCode: {
        EUR: 'XXBTZEUR',
        GBP: 'XXBTZGBP',
        USD: 'XXBTZUSD',
      },
    },
    isPending: false,
    isError: false,
    isSuccess: true,
  }),
}))

function wireFeatureStoreMockImplementations(): void {
  featureStoreState.setIsLightningEnabled.mockImplementation((enabled: boolean) => {
    featureStoreState.isLightningEnabled = enabled
  })
  featureStoreState.setIsMainnetAccessEnabled.mockImplementation((enabled: boolean) => {
    featureStoreState.isMainnetAccessEnabled = enabled
  })
  featureStoreState.setIsRegtestModeEnabled.mockImplementation((enabled: boolean) => {
    featureStoreState.isRegtestModeEnabled = enabled
  })
  featureStoreState.setIsSegwitAddressesEnabled.mockImplementation((enabled: boolean) => {
    featureStoreState.isSegwitAddressesEnabled = enabled
  })
  featureStoreState.setIsUtxoSelectionEnabled.mockImplementation((enabled: boolean) => {
    featureStoreState.isUtxoSelectionEnabled = enabled
  })
  featureStoreState.setIsArkadeEnabled.mockImplementation((enabled: boolean) => {
    featureStoreState.isArkadeEnabled = enabled
  })
  featureStoreState.setIsBarkEnabled.mockImplementation((enabled: boolean) => {
    featureStoreState.isBarkEnabled = enabled
  })
  featureStoreState.setIsPeriodicSyncEnabled.mockImplementation((enabled: boolean) => {
    featureStoreState.isPeriodicSyncEnabled = enabled
  })
  featureStoreState.setIsSecurityNoticesEnabled.mockImplementation((enabled: boolean) => {
    featureStoreState.isSecurityNoticesEnabled = enabled
  })
  featureStoreState.setIsAnnouncementsEnabled.mockImplementation((enabled: boolean) => {
    featureStoreState.isAnnouncementsEnabled = enabled
  })
  periodicSyncStoreState.setRailPeriodicSyncEnabled.mockImplementation(
    (rail: keyof typeof defaultPeriodicSyncRails, enabled: boolean) => {
      periodicSyncStoreState.rails[rail].isEnabled = enabled
    },
  )
  periodicSyncStoreState.setRailPeriodicSyncIntervalSeconds.mockImplementation(
    (rail: keyof typeof defaultPeriodicSyncRails, intervalSeconds: number) => {
      periodicSyncStoreState.rails[rail].intervalSeconds =
        clampIntervalSecondsForTests(intervalSeconds)
    },
  )
}

wireFeatureStoreMockImplementations()

/** Default unlocked signet wallet state for settings page tests. */
export function createDefaultWalletStoreState(): Record<string, unknown> {
  return {
    activeWalletId: 1,
    walletStatus: 'unlocked',
    networkMode: 'signet',
    addressType: 'taproot',
    accountId: 0,
    loadedDescriptorWallet: null,
    setNetworkMode: mockSetNetworkMode,
    setAddressType: mockSetAddressType,
    commitLoadedDescriptorWallet: mockCommitLoadedDescriptorWallet,
    setWalletStatus: vi.fn(),
    setCurrentAddress: mockSetCurrentAddress,
    setBalance: vi.fn(),
    setTransactions: vi.fn(),
    setLastSyncTime: vi.fn(),
    lockWallet: mockLockWallet,
  }
}

/** Reset mutable harness state between tests. */
export function resetSettingsPageTestState(): void {
  vi.clearAllMocks()
  wireFeatureStoreMockImplementations()
  mockExportChangeset.mockRejectedValue(
    new Error('No active wallet. Call create_wallet or load_wallet first.'),
  )
  mockResolveDescriptorWallet.mockResolvedValue({
    network: 'signet',
    addressType: 'taproot',
    accountId: 0,
    externalDescriptor: 'ext',
    internalDescriptor: 'int',
    changeSet: '{}',
    fullScanDone: false,
  })
  mockUpdateDescriptorWalletChangeset.mockResolvedValue(undefined)
  mockCloseArkadeSession.mockResolvedValue(undefined)
  mockRefreshArkadeSessionAfterNetworkSwitch.mockResolvedValue(undefined)
  mockLoadDescriptorWalletAndSync.mockResolvedValue(undefined)
  mockLoadDescriptorWalletWithoutSync.mockResolvedValue(undefined)
  mockTryLoadNearZeroSessionIntoMemory.mockResolvedValue(false)
  featureStoreState.isLightningEnabled = false
  featureStoreState.isMainnetAccessEnabled = false
  featureStoreState.isRegtestModeEnabled = false
  featureStoreState.isSegwitAddressesEnabled = false
  featureStoreState.isUtxoSelectionEnabled = false
  featureStoreState.isArkadeEnabled = false
  featureStoreState.isBarkEnabled = false
  featureStoreState.isPeriodicSyncEnabled = false
  featureStoreState.isSecurityNoticesEnabled = true
  featureStoreState.isAnnouncementsEnabled = false
  periodicSyncStoreState.rails = {
    onchain: { isEnabled: true, intervalSeconds: DEFAULT_PERIODIC_SYNC_INTERVAL_SECONDS },
    lightning: { isEnabled: true, intervalSeconds: DEFAULT_PERIODIC_SYNC_INTERVAL_SECONDS },
    arkade: { isEnabled: true, intervalSeconds: DEFAULT_PERIODIC_SYNC_INTERVAL_SECONDS },
    bark: { isEnabled: true, intervalSeconds: DEFAULT_PERIODIC_SYNC_INTERVAL_SECONDS },
  }
  nearZeroSecurityState.active = false
  mockWalletsState.data = []
  walletStoreState = createDefaultWalletStoreState()
}

walletStoreState = createDefaultWalletStoreState()
