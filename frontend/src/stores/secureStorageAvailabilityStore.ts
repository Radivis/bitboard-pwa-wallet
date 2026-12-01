import { create } from 'zustand'

interface SecureStorageAvailabilityState {
  isAvailable: boolean
  lastErrorMessage: string | null
  /** Use OPFS-focused copy when true; broader copy when false but DB still failed. */
  opfsLikelyUnsupported: boolean
  /**
   * The wallet SQLite file is in OPFS, and a read failed.
   * Distinct from "storage could not be opened", which is used when that file is absent.
   */
  walletDatabaseUnreadable: boolean
  markUnavailable: (payload: {
    lastErrorMessage: string | null
    opfsLikelyUnsupported: boolean
  }) => void
  markWalletDatabaseUnreadable: (lastErrorMessage: string | null) => void
  clearWalletDatabaseReadFailure: () => void
}

export const useSecureStorageAvailabilityStore = create<SecureStorageAvailabilityState>((set) => ({
  isAvailable: true,
  lastErrorMessage: null,
  opfsLikelyUnsupported: false,
  walletDatabaseUnreadable: false,
  markUnavailable: ({ lastErrorMessage, opfsLikelyUnsupported }) =>
    set({
      isAvailable: false,
      lastErrorMessage,
      opfsLikelyUnsupported,
      walletDatabaseUnreadable: false,
    }),
  markWalletDatabaseUnreadable: (lastErrorMessage) =>
    set({ walletDatabaseUnreadable: true, lastErrorMessage }),
  clearWalletDatabaseReadFailure: () =>
    set({
      isAvailable: true,
      lastErrorMessage: null,
      opfsLikelyUnsupported: false,
      walletDatabaseUnreadable: false,
    }),
}))
