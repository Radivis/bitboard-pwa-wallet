import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'

/** react-hooks "recommended" here is the classic two rules, not plugin v7's expanded flat.recommended (React Compiler). */

/** Tailwind type utilities. Color utilities such as `text-[var(--token)]` stay allowed. */
const rawTypeUtilityPattern =
  /(?:^|[^A-Za-z0-9-])(?:text-(?:xs|sm|base|lg|xl|[2-9]xl|\[[0-9])|font-(?:thin|extralight|light|normal|medium|semibold|bold|extrabold|black)\b|leading-|tracking-)/

const rawTypeUtilityMessage =
  'Use a design-type class from design-type.ts. Raw Tailwind size, weight, leading, and tracking utilities are not legal type.'

const MAIN_THREAD_DECRYPT_MESSAGE =
  'Handling plaintext wallet secrets on the main thread is limited to the allowlist in this file and "Known main-thread plaintext exceptions" in doc/SECURITY.md. Prefer a worker method that returns only the needed result, or add this file to both places.'

const ENCRYPTION_IMPORT_GROUPS = [
  '@/db/encryption',
  './encryption',
  '../encryption',
  '**/db/encryption',
]

const PERSISTENCE_IMPORT_GROUPS = [
  '@/db/wallet-persistence',
  './wallet-persistence',
  '../wallet-persistence',
  '**/db/wallet-persistence',
]

const RESTRICTED_ENCRYPTION_IMPORTS = ['decryptData', 'decryptDataWithPassword']

const RESTRICTED_MNEMONIC_REVEAL_IMPORTS = ['revealStoredMnemonic']

const REVEAL_WALLET_MNEMONIC_IMPORT_GROUPS = [
  '@/lib/wallet/reveal-wallet-mnemonic',
  '**/lib/wallet/reveal-wallet-mnemonic',
]

const RESTRICTED_REVEAL_WALLET_MNEMONIC_IMPORTS = ['revealWalletMnemonic']

const RESTRICTED_PERSISTENCE_IMPORTS = [
  'loadWalletSecrets',
  'loadWalletSecretsPayload',
  'loadWalletSecretsWithPassword',
  'updateWalletSecretsPayloadWithRetry',
  'saveWalletSecrets',
]

function namesExcept(allNames, allowedNames) {
  const allowed = new Set(allowedNames)
  return allNames.filter((name) => !allowed.has(name))
}

/** Bans the decrypt helpers this file is not already permitted to import. */
function mainThreadDecryptImportRestriction(allowed = {}) {
  const patterns = []
  const encryptionNames = namesExcept(RESTRICTED_ENCRYPTION_IMPORTS, allowed.encryption ?? [])
  const mnemonicRevealNames = namesExcept(
    RESTRICTED_MNEMONIC_REVEAL_IMPORTS,
    allowed.mnemonicReveal ?? [],
  )
  const revealWalletMnemonicNames = namesExcept(
    RESTRICTED_REVEAL_WALLET_MNEMONIC_IMPORTS,
    allowed.revealWalletMnemonic ?? [],
  )
  const persistenceNames = namesExcept(RESTRICTED_PERSISTENCE_IMPORTS, allowed.persistence ?? [])

  if (encryptionNames.length > 0) {
    patterns.push({
      group: ENCRYPTION_IMPORT_GROUPS,
      importNames: encryptionNames,
      message: MAIN_THREAD_DECRYPT_MESSAGE,
    })
  }
  if (mnemonicRevealNames.length > 0) {
    patterns.push({
      group: ENCRYPTION_IMPORT_GROUPS,
      importNames: mnemonicRevealNames,
      message: MAIN_THREAD_DECRYPT_MESSAGE,
    })
  }
  if (revealWalletMnemonicNames.length > 0) {
    patterns.push({
      group: REVEAL_WALLET_MNEMONIC_IMPORT_GROUPS,
      importNames: revealWalletMnemonicNames,
      message: MAIN_THREAD_DECRYPT_MESSAGE,
    })
  }
  if (persistenceNames.length > 0) {
    patterns.push({
      group: PERSISTENCE_IMPORT_GROUPS,
      importNames: persistenceNames,
      message: MAIN_THREAD_DECRYPT_MESSAGE,
    })
  }

  return ['error', { patterns }]
}

function allowMainThreadDecryptImports(files, allowed) {
  return {
    files,
    rules: {
      'no-restricted-imports': mainThreadDecryptImportRestriction(allowed),
    },
  }
}

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'eslint.config.js',
      'playwright-report/**',
      'src/routeTree.gen.ts',
      'src/wasm-pkg/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_' },
      ],
      'react-hooks/exhaustive-deps': 'error',
      'react-hooks/rules-of-hooks': 'error',
      'react-refresh/only-export-components': [
        'warn',
        { allowConstantExport: true },
      ],
    },
  },
  {
    // Catch snake_case field leaks in app code (wire/DB layers use dedicated files).
    files: ['src/**/*.{ts,tsx}'],
    ignores: [
      'src/workers/**',
      'src/lib/lightning/lightning-wire-types.ts',
      'src/db/**',
      'src/wasm-pkg/**',
      'src/**/*.test.ts',
      'src/**/*.test.tsx',
      'src/**/__tests__/**',
      'src/test-utils/**',
      'src/pages/setup/**',
      'src/routeTree.gen.ts',
      'src/vite-env.d.ts',
    ],
    rules: {
      '@typescript-eslint/naming-convention': [
        'error',
        {
          selector: 'objectLiteralProperty',
          format: ['camelCase', 'UPPER_CASE'],
          leadingUnderscore: 'allow',
          filter: {
            regex: '_',
            match: true,
          },
        },
      ],
    },
  },
  {
    files: [
      'src/components/design/**/*.{ts,tsx}',
      'src/components/PageHeader.tsx',
      'src/lib/library/article-shared.tsx',
    ],
    ignores: ['src/components/design/**/__tests__/**'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: `Literal[value=/${rawTypeUtilityPattern.source}/]`,
          message: rawTypeUtilityMessage,
        },
        {
          selector: `TemplateElement[value.raw=/${rawTypeUtilityPattern.source}/]`,
          message: rawTypeUtilityMessage,
        },
      ],
    },
  },
  {
    files: ['src/routes/**/*.{ts,tsx}'],
    rules: {
      // TanStack Router files export `Route` and define local route components; not compatible with "single component export".
      'react-refresh/only-export-components': 'off',
    },
  },
  {
    // Tooling scripts run under Node and routinely use Playwright's `page.evaluate(...)`,
    // whose callback bodies execute inside a browser context. Both global sets are needed.
    files: ['scripts/**/*.{js,mjs,cjs}'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.node, ...globals.browser },
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: [
      'src/**/__tests__/**',
      'src/**/*.test.ts',
      'src/**/*.test.tsx',
      'src/test-utils/**',
    ],
    rules: {
      'no-restricted-imports': mainThreadDecryptImportRestriction(),
    },
  },
  allowMainThreadDecryptImports(['src/lib/wallet/reveal-wallet-mnemonic.ts'], {
    mnemonicReveal: RESTRICTED_MNEMONIC_REVEAL_IMPORTS,
  }),
  allowMainThreadDecryptImports(['src/components/wallet/SeedPhraseBackup.tsx'], {
    revealWalletMnemonic: RESTRICTED_REVEAL_WALLET_MNEMONIC_IMPORTS,
  }),
  allowMainThreadDecryptImports(['src/db/wallet-persistence.ts'], {
    encryption: RESTRICTED_ENCRYPTION_IMPORTS,
  }),
  allowMainThreadDecryptImports(['src/db/near-zero-security.ts'], {
    encryption: RESTRICTED_ENCRYPTION_IMPORTS,
  }),
  allowMainThreadDecryptImports(
    [
      'src/lib/lightning/lightning-dashboard-sync.ts',
      'src/lib/esplora/mainnet-onchain-balance-probe.ts',
    ],
    { persistence: ['loadWalletSecretsPayload'] },
  ),
  allowMainThreadDecryptImports(
    ['src/db/data-migrations/run-pending-wallet-data-migrations.ts'],
    { persistence: ['updateWalletSecretsPayloadWithRetry'] },
  ),
  allowMainThreadDecryptImports(
    [
      'src/lib/lightning/lightning-wallet-secrets.ts',
      'src/lib/lightning/lightning-wallet-snapshot-persistence.ts',
    ],
    { persistence: ['loadWalletSecretsPayload', 'updateWalletSecretsPayloadWithRetry'] },
  ),
  allowMainThreadDecryptImports(['src/lib/bark/e2e/e2e-bark-regtest-control.ts'], {
    persistence: ['loadWalletSecrets'],
  }),
)
