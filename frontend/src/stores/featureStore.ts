import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { sqliteStorage } from '@/db/storage-adapter'
import { securityNoticesEnabledByDefault } from '@/lib/inbox/security-notices-default'

interface FeatureState {
  isLightningEnabled: boolean
  setIsLightningEnabled: (enabled: boolean) => void
  /** When false, Mainnet cannot be selected until enabled under Settings → Features. */
  isMainnetAccessEnabled: boolean
  setIsMainnetAccessEnabled: (enabled: boolean) => void
  /** When false, Regtest cannot be selected until enabled under Settings → Features (developer use). */
  isRegtestModeEnabled: boolean
  setIsRegtestModeEnabled: (enabled: boolean) => void
  /**
   * When false (default), the wallet stays Taproot-first UX: no SegWit-vs-Taproot pickers or badges.
   * When true, users can choose SegWit (BIP84) vs Taproot (BIP86) in Settings and see related labels.
   */
  isSegwitAddressesEnabled: boolean
  setIsSegwitAddressesEnabled: (enabled: boolean) => void
  /** When true, send review shows manual UTXO selection controls. */
  isUtxoSelectionEnabled: boolean
  setIsUtxoSelectionEnabled: (enabled: boolean) => void
  /** When true, Arkade (VTXO) layer is available on mainnet, testnet, and signet. */
  isArkadeEnabled: boolean
  setIsArkadeEnabled: (enabled: boolean) => void
  /** When true, a Signet wallet opens a public-Signet Bark session. */
  isBarkEnabled: boolean
  setIsBarkEnabled: (enabled: boolean) => void
  /** When true, rails may poll providers on a configurable interval (Settings → Main). */
  isPeriodicSyncEnabled: boolean
  setIsPeriodicSyncEnabled: (enabled: boolean) => void
  /** When true, startup downloads security notices. Defaults to on, except the Playwright dev server. */
  isSecurityNoticesEnabled: boolean
  setIsSecurityNoticesEnabled: (enabled: boolean) => void
  /** When true, startup also downloads announcement notes. */
  isAnnouncementsEnabled: boolean
  setIsAnnouncementsEnabled: (enabled: boolean) => void
}

type LegacyFeaturePersistedState = {
  lightningEnabled?: boolean
  mainnetAccessEnabled?: boolean
  regtestModeEnabled?: boolean
  segwitAddressesEnabled?: boolean
}

function migrateLegacyFeatureState(persistedState: unknown): Partial<FeatureState> | undefined {
  if (persistedState == null || typeof persistedState !== 'object') {
    return undefined
  }
  const legacy = persistedState as LegacyFeaturePersistedState & Partial<FeatureState>
  if ('isLightningEnabled' in legacy) {
    return {
      ...legacy,
      isUtxoSelectionEnabled: legacy.isUtxoSelectionEnabled ?? false,
      isArkadeEnabled: legacy.isArkadeEnabled ?? false,
      isBarkEnabled: legacy.isBarkEnabled ?? false,
      isPeriodicSyncEnabled: legacy.isPeriodicSyncEnabled ?? false,
    }
  }
  return {
    isLightningEnabled: legacy.lightningEnabled ?? false,
    isMainnetAccessEnabled: legacy.mainnetAccessEnabled ?? false,
    isRegtestModeEnabled: legacy.regtestModeEnabled ?? false,
    isSegwitAddressesEnabled: legacy.segwitAddressesEnabled ?? false,
    isUtxoSelectionEnabled: false,
    isArkadeEnabled: false,
    isBarkEnabled: false,
    isPeriodicSyncEnabled: false,
  }
}

export function migrateFeaturePersistedState(persistedState: unknown, version: number): unknown {
  const base = migrateLegacyFeatureState(persistedState) ?? persistedState
  if (base != null && typeof base === 'object') {
    const merged = { ...base } as FeatureState
    if (version < 3) {
      merged.isArkadeEnabled = merged.isArkadeEnabled ?? false
    }
    if (version < 4) {
      merged.isPeriodicSyncEnabled = merged.isPeriodicSyncEnabled ?? false
    }
    if (version < 5) {
      merged.isBarkEnabled = merged.isBarkEnabled ?? false
    }
    if (version < 6) {
      merged.isAnnouncementsEnabled = merged.isAnnouncementsEnabled ?? false
      merged.isSecurityNoticesEnabled = merged.isSecurityNoticesEnabled ?? true
    }
    return merged
  }
  return base
}

export const useFeatureStore = create<FeatureState>()(
  persist(
    (set) => ({
      isLightningEnabled: false,
      setIsLightningEnabled: (enabled) => set({ isLightningEnabled: enabled }),
      isMainnetAccessEnabled: false,
      setIsMainnetAccessEnabled: (enabled) => set({ isMainnetAccessEnabled: enabled }),
      isRegtestModeEnabled: false,
      setIsRegtestModeEnabled: (enabled) => set({ isRegtestModeEnabled: enabled }),
      isSegwitAddressesEnabled: false,
      setIsSegwitAddressesEnabled: (enabled) => set({ isSegwitAddressesEnabled: enabled }),
      isUtxoSelectionEnabled: false,
      setIsUtxoSelectionEnabled: (enabled) => set({ isUtxoSelectionEnabled: enabled }),
      isArkadeEnabled: false,
      setIsArkadeEnabled: (enabled) => set({ isArkadeEnabled: enabled }),
      isBarkEnabled: false,
      setIsBarkEnabled: (enabled) => set({ isBarkEnabled: enabled }),
      isPeriodicSyncEnabled: false,
      setIsPeriodicSyncEnabled: (enabled) => set({ isPeriodicSyncEnabled: enabled }),
      isSecurityNoticesEnabled: securityNoticesEnabledByDefault(import.meta.env),
      setIsSecurityNoticesEnabled: (enabled) => set({ isSecurityNoticesEnabled: enabled }),
      isAnnouncementsEnabled: false,
      setIsAnnouncementsEnabled: (enabled) => set({ isAnnouncementsEnabled: enabled }),
    }),
    {
      name: 'feature-storage',
      storage: createJSONStorage(() => sqliteStorage),
      version: 6,
      migrate: migrateFeaturePersistedState,
      partialize: (state) => ({
        isLightningEnabled: state.isLightningEnabled,
        isMainnetAccessEnabled: state.isMainnetAccessEnabled,
        isRegtestModeEnabled: state.isRegtestModeEnabled,
        isSegwitAddressesEnabled: state.isSegwitAddressesEnabled,
        isUtxoSelectionEnabled: state.isUtxoSelectionEnabled,
        isArkadeEnabled: state.isArkadeEnabled,
        isBarkEnabled: state.isBarkEnabled,
        isPeriodicSyncEnabled: state.isPeriodicSyncEnabled,
        isSecurityNoticesEnabled: state.isSecurityNoticesEnabled,
        isAnnouncementsEnabled: state.isAnnouncementsEnabled,
      }),
    },
  ),
)
