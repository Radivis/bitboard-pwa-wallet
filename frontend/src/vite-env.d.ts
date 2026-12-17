/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/react" />

interface ImportMetaEnv {
  /** From repository root `VERSION` at build time (`vite.config.ts`). */
  readonly VITE_APP_VERSION: string
  readonly VITE_API_BASE_URL: string
  /** Set by Vite define when CI env var is present (e.g. GitHub Actions). Used to disable dev overlays in E2E. */
  readonly CI?: boolean
  /**
   * Playwright sets this to `false` on the E2E dev server so security notices
   * start off and tests do not contact the notice relays. Ignored outside dev.
   */
  readonly VITE_E2E_SECURITY_NOTICES?: string
  /** E2E-only switch to use in-memory Lightning NWC mock backend. */
  readonly VITE_E2E_NWC_MOCK?: string
  /** E2E-only switch to serve mocked Ark operator responses via Vite middleware. */
  readonly VITE_E2E_ARKADE_MOCK?: string
  /** E2E-only: real local arkd via arkade-regtest (no operator mock). */
  readonly VITE_E2E_ARKADE_REGTEST?: string
  /** E2E-only: local captaind on the arkade-regtest chain. */
  readonly VITE_E2E_BARK_REGTEST?: string
  readonly VITE_BARK_REGTEST_SERVER_URL?: string
  readonly VITE_BARK_REGTEST_ESPLORA_URL?: string
  /** Local arkd operator URL for regtest (dev / E2E). */
  readonly VITE_ARKADE_OPERATOR_REGTEST?: string
  /** Set to `1` or `true` to hide TanStack Router devtools in dev (e.g. for screenshots). */
  readonly VITE_HIDE_ROUTER_DEVTOOLS?: string
  /**
   * Set to `1` only in dev/CI (non-production Vite builds) to use fast Argon2id params.
   * Must not be set for `vite build` / production; see `argon2-ci-env.ts` and `vite.config.ts`.
   */
  readonly VITE_ARGON2_CI?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

/** Test hook for E2E: returns lab state. Only set when import.meta.env.DEV. */
interface Window {
  __labGetState?: () => Promise<import('@/workers/lab-api').LabState>
  /** E2E: full tx details (incl. mempool) from lab worker. Only set when import.meta.env.DEV. */
  __labGetTransaction?: (
    txid: string,
  ) => Promise<import('@/workers/lab-api').LabTxDetails | null>
  /** DEV E2E: SPA navigate to lab tx viewer (avoids reload before OPFS persists mempool). */
  __e2eNavigateToLabTx?: (txid: string) => Promise<void>
  /** DEV E2E: SPA navigate to Arkade receive (avoids full reload that locks the wallet). */
  __e2eNavigateToReceiveArkade?: () => Promise<void>
  __E2E_NWC__?: {
    setFailing: (value: boolean) => void
    setBalanceSats: (value: number) => void
    addPayment: (payment: import('@/lib/lightning/lightning-backend-service').LightningPayment) => void
    reset: () => void
  }
  __E2E_ARKADE__?: import('@/lib/arkade/e2e/e2e-arkade-mock-control').E2eArkadeMockControl
  /** DEV + `VITE_E2E_ARKADE_REGTEST`: export boarded-wallet fixture for Rust regtest. */
  __e2eExportBoardedWalletSdkPersistenceJson?: () => Promise<string>
  /**
   * DEV + `VITE_E2E_BARK_REGTEST`: when true, a Bark sync does not progress live
   * emergency exits. The refresh regtest test sets this so it can still cancel.
   */
  __bitcoinCodexE2eSkipBarkExitSettle?: boolean
  /** DEV + `VITE_E2E_BARK_REGTEST`: mnemonic and Bark record envelope after a board flush. */
  __e2eExportBoardedBarkFixture?: (password: string) => Promise<
    import('@/lib/bark/e2e/e2e-bark-regtest-control').BarkBoardedFixture
  >
  /** DEV + `VITE_E2E_ARKADE_REGTEST`: read operator trust status from the live WASM session. */
  __e2eGetOperatorTrustStatus?: () => Promise<
    import('@/workers/arkade-api').ArkadeOperatorTrustStatus
  >
  /** DEV + `VITE_E2E_ARKADE_REGTEST`: WASM + UI snapshot for unilateral-exit / Esplora debugging. */
  __e2eExportUnilateralExitDebugSnapshot?: () => Promise<
    import('@/lib/arkade/e2e/e2e-arkade-regtest-control').E2eUnilateralExitDebugSnapshot
  >
  /** DEV + `VITE_E2E_ARKADE_REGTEST`: send RESUME to the unilateral-exit actor after a paused error. */
  __e2eResumeUnilateralExitAutomation?: () => void
  /** DEV + VITE_E2E_ARKADE_REGTEST: re-sync bumper wallet and refresh batch estimate queries. */
  __e2eRefreshOnchainBumperInfo?: () => Promise<number>
  /** DEV: local confirmed receive so a wipe test can show a known on-chain total. Not broadcast. */
  __e2eSeedDescriptorBalance?: (
    seed: import('@/lib/wallet/e2e/e2e-descriptor-balance-seed').E2eDescriptorBalanceSeed,
  ) => Promise<void>
}
