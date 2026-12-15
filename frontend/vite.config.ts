import fs from 'node:fs'
import path from 'path'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import { readBitcoinCodexVersion } from './shared/bitcoin-codex-version.ts'
import { arkOperatorViteProxyEntries } from './src/lib/arkade/arkade-operator-proxy.ts'
import { devServerFlagResponseHeaders } from './src/lib/e2e/dev-server-flag-headers.ts'
import { e2eArkadeOperatorMockPlugin } from './src/lib/arkade/e2e/vite-e2e-arkade-operator-mock-plugin.ts'
import { esploraViteProxyEntries } from './src/lib/esplora/esplora-service-whitelist.ts'
import { fiatRateViteProxyEntries } from './src/lib/fiat/fiat-rate-service-whitelist.ts'
import { faucetViteProxyEntries } from './src/lib/faucet/faucet-definitions.ts'
import { barkServerNoticeVitePlugin } from './src/lib/bark/bark-server-notice-vite-plugin.ts'
import { lnurlViteDevProxyPlugin } from './src/lib/lightning/lnurl-vite-dev-proxy-plugin.ts'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import wasm from 'vite-plugin-wasm'
const projectRoot = path.dirname(fileURLToPath(import.meta.url))

/** Safe segment for Workbox `cacheId` (alphanumeric + hyphens). */
function sanitizeWorkboxCacheIdSegment(version: string): string {
  const collapsed = version.replace(/[^a-zA-Z0-9-]+/g, '-').replace(/-+/g, '-')
  const trimmed = collapsed.replace(/^-|-$/g, '')
  return trimmed.length > 0 ? trimmed : 'unknown'
}

const workboxCacheId = `bitcoin-codex-${sanitizeWorkboxCacheIdSegment(readBitcoinCodexVersion())}`

/** Same directive string Vercel sends. Only the dev server sends it report-only. */
function walletContentSecurityPolicy(): string {
  const vercelConfig = JSON.parse(
    fs.readFileSync(path.join(projectRoot, 'vercel.json'), 'utf8'),
  ) as {
    headers?: { source: string; headers?: { key: string; value: string }[] }[]
  }
  const globalHeaders = vercelConfig.headers?.find((rule) => rule.source === '/(.*)')?.headers
  const policy = globalHeaders?.find((header) => header.key === 'Content-Security-Policy')
  if (policy != null) return policy.value
  throw new Error('frontend/vercel.json is missing a global Content-Security-Policy')
}

const ARKADE_SDK_VENDOR_NODE_MODULES = path.join(
  projectRoot,
  '.vendor-deps/node_modules',
)

/** Resolve path for a package name under a node_modules root (supports scoped names). */
function resolvePackageDir(nodeModulesRoot: string, packageName: string): string {
  if (packageName.startsWith('@')) {
    const [scope, ...nameParts] = packageName.split('/')
    return path.join(nodeModulesRoot, scope, nameParts.join('/'))
  }
  return path.join(nodeModulesRoot, packageName)
}

/**
 * When root `node_modules` is incomplete (e.g. EACCES during `npm install`), alias
 * `@arkade-os/sdk` and its runtime dependencies from `.vendor-deps/` if present.
 */
function arkadeSdkVendorResolveAliases(): { find: string | RegExp; replacement: string }[] {
  const vendorRoot = ARKADE_SDK_VENDOR_NODE_MODULES
  const mainBtcSigner = resolvePackageDir(
    path.join(projectRoot, 'node_modules'),
    '@scure/btc-signer',
  )
  const vendorSdk = resolvePackageDir(vendorRoot, '@arkade-os/sdk')
  if (!fs.existsSync(vendorSdk) || fs.existsSync(mainBtcSigner)) {
    return []
  }

  const packageNames = [
    '@arkade-os/sdk',
    '@bitcoinerlab/descriptors-scure',
    '@marcbachmann/cel-js',
    '@noble/curves',
    '@noble/hashes',
    '@noble/secp256k1',
    '@scure/base',
    '@scure/bip32',
    '@scure/bip39',
    '@scure/btc-signer',
    'bip68',
    'ws-electrumx-client',
  ]

  return packageNames
    .map((packageName) => {
      const packageDir = resolvePackageDir(vendorRoot, packageName)
      if (!fs.existsSync(packageDir)) return null
      return {
        find: packageName,
        replacement: packageDir,
      }
    })
    .filter((entry): entry is { find: string; replacement: string } => entry != null)
}

/** Escape a string for use literally inside a RegExp source (paths, filename slugs, etc.). */
function escapeRegExpLiteral(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

const fiatRatesDevProxy = Object.fromEntries(
  fiatRateViteProxyEntries().map((e) => [
    e.localPrefix,
    {
      target: e.targetOrigin,
      changeOrigin: true,
      secure: true,
      rewrite: (reqPath: string) =>
        reqPath.replace(
          new RegExp(`^${escapeRegExpLiteral(e.localPrefix)}`),
          e.upstreamPathPrefix,
        ),
    },
  ]),
)

const isE2eArkadeMockEnabled = process.env.VITE_E2E_ARKADE_MOCK === 'true'

const arkOperatorDevProxy = isE2eArkadeMockEnabled
  ? {}
  : Object.fromEntries(
  arkOperatorViteProxyEntries().map((e) => [
    e.localPrefix,
    {
      target: e.targetOrigin,
      changeOrigin: true,
      secure: true,
      rewrite: (reqPath: string) =>
        reqPath.replace(
          new RegExp(`^${escapeRegExpLiteral(e.localPrefix)}`),
          e.upstreamPathPrefix,
        ),
    },
  ]),
)

const esploraDevProxy = Object.fromEntries(
  esploraViteProxyEntries().map((e) => [
    e.localPrefix,
    {
      target: e.targetOrigin,
      changeOrigin: true,
      secure: true,
      rewrite: (reqPath: string) =>
        reqPath.replace(
          new RegExp(`^${escapeRegExpLiteral(e.localPrefix)}`),
          e.upstreamPathPrefix,
        ),
    },
  ]),
)

const faucetDevProxy = Object.fromEntries(
  faucetViteProxyEntries().map((e) => [
    e.localPrefix,
    {
      target: e.targetOrigin,
      changeOrigin: true,
      secure: true,
      rewrite: (reqPath: string) =>
        reqPath.replace(
          new RegExp(`^${escapeRegExpLiteral(e.localPrefix)}`),
          e.upstreamPathPrefix,
        ),
    },
  ]),
)

/**
 * TanStack Router matches `routeFileIgnorePattern` against each filename under `routes/`.
 * TSX modules in `src/routes/library/articles/` are article content, not routes — discover them from disk so new files do not require manual regex updates.
 */
function libraryArticleRouteIgnorePattern(): string {
  const articlesDir = path.join(projectRoot, 'src/routes/library/articles')
  let tsxFiles: string[]
  try {
    tsxFiles = fs.readdirSync(articlesDir).filter((f) => f.endsWith('.tsx'))
  } catch {
    return '__tests__'
  }
  if (tsxFiles.length === 0) {
    return '__tests__'
  }
  const escapedBasenames = tsxFiles.map((f) => escapeRegExpLiteral(f.replace(/\.tsx$/i, '')))
  return `__tests__|^(?:${escapedBasenames.join('|')})\\.tsx$`
}

/** Fail `vite build` if fast Argon2 (CI) is enabled for a production bundle. */
function rejectArgon2CiInProductionBuild(): Plugin {
  return {
    name: 'reject-argon2-ci-in-production-build',
    configResolved(config) {
      if (config.mode !== 'production') return
      if (process.env.VITE_ARGON2_CI === '1') {
        throw new Error(
          'Security: VITE_ARGON2_CI=1 is not allowed in production builds. Use fast Argon2 only in dev/CI (non-production Vite mode).',
        )
      }
    },
  }
}

export default defineConfig({
  define: {
    // Expose CI to app so we can disable dev overlays (e.g. TanStack Router Devtools)
    // that intercept pointer events and break E2E tests.
    'import.meta.env.CI': JSON.stringify(!!process.env.CI),
    'import.meta.env.VITE_APP_VERSION': JSON.stringify(readBitcoinCodexVersion()),
  },
  plugins: [
    // vite-plugin-wasm embeds WASM as a data URL only when a plugin named
    // "vitest" is present. Vitest 5 no longer registers that name, so jsdom
    // fetch() receives a root-relative .wasm path and throws ERR_INVALID_URL.
    ...(process.env.VITEST ? [{ name: 'vitest' }] : []),
    rejectArgon2CiInProductionBuild(),
    lnurlViteDevProxyPlugin(),
    barkServerNoticeVitePlugin(),
    e2eArkadeOperatorMockPlugin(),
    tanstackRouter({
      target: 'react',
      autoCodeSplitting: true,
      routeFileIgnorePattern: libraryArticleRouteIgnorePattern(),
    }),
    react(),
    tailwindcss(),
    wasm(),
    VitePWA({
      // User confirms refresh so sends / password flows are not interrupted mid-action.
      registerType: 'prompt',
      manifest: {
        name: 'Bitcoin Codex',
        short_name: 'Codex',
        description: 'A Progressive Web App Bitcoin wallet',
        theme_color: '#1a1a2e',
        background_color: '#1a1a2e',
        display: 'standalone',
        scope: '/',
        start_url: '/',
        icons: [
          {
            src: '/pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: '/pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
          },
          {
            src: '/pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // Version-scoped so a new release gets a fresh precache namespace (see repository root VERSION).
        cacheId: workboxCacheId,
        cleanupOutdatedCaches: true,
        // Default 2 MiB is too small for WASM bundles (bitcoin_codex_crypto ~2.2 MiB, bitcoin_codex_arkade ~6.1 MiB).
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2,wasm}'],
        runtimeCaching: [],
      },
    }),
  ],
  resolve: {
    alias: [
      // Force the bare `katex` specifier to resolve to KaTeX's **ESM** entry
      // (`katex/dist/katex.mjs`) rather than its CJS UMD entry
      // (`katex/dist/katex.js`). `react-katex` is itself a CJS UMD bundle
      // that does `require("katex")`, and Node's conditional-exports
      // resolution would normally pick the CJS variant. Rolldown's CJS-to-CJS
      // interop hoists the webpack UMD closure incorrectly: the ~343
      // top-level `defineMacro(...)` calls register macros in one scope while
      // the parser ends up reading a different macros table at render time —
      // this is the same class of bug as vitejs/vite#22176. Routing the
      // `katex` specifier to the ESM build sidesteps the CJS interop entirely
      // and lets Rolldown bundle KaTeX as plain ESM with all side effects
      // intact. The regex anchor keeps `katex/dist/katex.min.css` and other
      // sub-paths unchanged.
      {
        find: /^katex$/,
        replacement: path.resolve(
          projectRoot,
          './node_modules/katex/dist/katex.mjs',
        ),
      },
      { find: '@', replacement: path.resolve(projectRoot, './src') },
      { find: '@shared', replacement: path.resolve(projectRoot, './shared') },
      // Cross-project-safe aliases — the same module identifiers also resolve
      // from the landing-page Vite/TS configs, so files under `frontend/shared/`
      // can import them without depending on `@/...` (which differs per project root).
      {
        find: '@legal-entity-fields',
        replacement: path.resolve(
          projectRoot,
          './src/components/LegalEntityFields.tsx',
        ),
      },
      {
        find: '@legal-entity',
        replacement: path.resolve(
          projectRoot,
          './src/legal-entity/legal-entity.ts',
        ),
      },
      ...arkadeSdkVendorResolveAliases(),
      // jsdom has no Worker. Wallet and lab migrations open `kysely-wasqlite-worker`
      // on the first query, which throws `Worker is not defined` in Vitest.
      ...(process.env.VITEST
        ? [
            {
              find: 'kysely-wasqlite-worker',
              replacement: path.resolve(
                projectRoot,
                './src/db/vitest-wasqlite-worker-dialect.ts',
              ),
            },
          ]
        : []),
    ],
  },
  server: {
    host: process.env.E2E_DEV_SERVER_PORT ? '127.0.0.1' : undefined,
    port: Number(process.env.E2E_DEV_SERVER_PORT) || 3000,
    strictPort: process.env.E2E_DEV_SERVER_PORT != null && process.env.E2E_DEV_SERVER_PORT !== '',
    headers: {
      'Content-Security-Policy-Report-Only': walletContentSecurityPolicy(),
      ...devServerFlagResponseHeaders(process.env),
    },
    proxy: {
      ...arkOperatorDevProxy,
      ...esploraDevProxy,
      ...fiatRatesDevProxy,
      ...faucetDevProxy,
    },
  },
  preview: {
    headers: {
      'Content-Security-Policy': walletContentSecurityPolicy(),
    },
  },
  optimizeDeps: {
    exclude: ['kysely-wasqlite-worker'],
    // Vite's HTML crawl never sees module workers. A dependency that shows up
    // only after a worker starts is optimized late, then Vite full-reloads
    // ("optimized dependencies changed. reloading"). Playwright is already
    // waiting for that document, so the navigation sits until the test timeout.
    // - @getalby/sdk: lightning worker (otherwise the worker import 504s)
    // - nostr-tools/pool: nostr notice worker. Security notices default on, so
    //   a normal dev session starts this worker. Playwright sets
    //   VITE_E2E_SECURITY_NOTICES=false so E2E does not.
    include: ['@getalby/sdk', 'nostr-tools/pool'],
  },
  worker: {
    format: 'es',
    // Vite 8 (Rolldown) bundles workers separately; wasm imports need the plugin here too.
    plugins: () => [
      ...(process.env.VITEST ? [{ name: 'vitest' }] : []),
      wasm(),
    ],
  },
  build: {
    // Default Rollup output uses content-hashed filenames under `assets/`; those pair with long Cache-Control on Vercel.
    outDir: 'dist',
    target: 'esnext',
    // Rolldown default is 500 kB (see chunkSizeWarningLimit). Per-package vendor groups fix the former ~1.5 MiB
    // entry chunk. The `zxcvbn` library remains one ~800 kB async chunk when lazy-loaded (cannot be split further).
    chunkSizeWarningLimit: 1024,
    // Put each top-level package in its own async chunk so no single vendor blob embeds unrelated dependencies.
    rolldownOptions: {
      output: {
        // Force module evaluation order to follow the static dependency graph.
        // Defends against the rolldown/rolldown#8812 (TinyMCE) /
        // rolldown/rolldown#9225 (@noble/curves+@noble/hashes) class of bug
        // where chunk extraction reorders side-effect modules across vendor
        // chunks. Cheap insurance — see also the `katex` alias under
        // `resolve.alias` for the actual KaTeX-specific fix.
        strictExecutionOrder: true,
        codeSplitting: {
          minSize: 20_000,
          groups: [
            {
              priority: 1,
              test: /node_modules[\\/]/,
              name(moduleId: string) {
                const normalized = moduleId.replace(/\\/g, '/')
                const marker = '/node_modules/'
                const idx = normalized.indexOf(marker)
                if (idx === -1) return null
                const rest = normalized.slice(idx + marker.length)
                const segments = rest.split('/').filter(Boolean)
                if (segments.length === 0) return 'vendor'
                const packageRoot = segments[0].startsWith('@')
                  ? `${segments[0]}/${segments[1] ?? ''}`
                  : segments[0]
                return `vendor-${packageRoot.replace(/[@/]/g, '-')}`
              },
            },
          ],
        },
      },
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test-utils/setup.ts'],
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    // Local runs keep Vitest's default worker count. CI caps parallelism so
    // four jsdom forks stay within GitHub-hosted RAM (see Frontend quality).
    ...(process.env.CI ? { maxWorkers: 4 } : {}),
    coverage: {
      provider: 'v8',
      // Only 'lcov' for HTML (writes coverage/lcov-report/). Avoid 'html' to prevent duplicate coverage/ and coverage/lcov-report/.
      reporter: ['text', 'lcov'],
      include: ['src/**/*.ts', 'src/**/*.tsx'],
      exclude: [
        '**/*.d.ts',
        '**/__tests__/**',
        '**/test-utils/**',
        '**/routeTree.gen.ts',
      ],
    },
  },
})
