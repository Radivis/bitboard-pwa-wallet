import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import { readBitcoinCodexVersion } from '../frontend/shared/bitcoin-codex-version';

const projectRoot = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(projectRoot, '../frontend');
const frontendSrc = path.resolve(frontendRoot, 'src');

const walletAppVersion = readBitcoinCodexVersion();

/** React packages from this app only — shared TSX under ../frontend/ must not resolve react from there. */
const reactRoot = path.resolve(projectRoot, 'node_modules/react')
const reactDomRoot = path.resolve(projectRoot, 'node_modules/react-dom')

/**
 * `frontend/src/lib/shared/utils.ts` imports these. Bare imports resolve from
 * that file, which never walks into this package's node_modules.
 */
const clsxRoot = path.resolve(projectRoot, 'node_modules/clsx')
const tailwindMergeRoot = path.resolve(projectRoot, 'node_modules/tailwind-merge')

function importerIsInsideFrontend(importer: string | undefined): boolean {
  if (importer == null) return false
  const pathWithoutQuery = importer.split('?')[0] ?? importer
  const filesystemPath = pathWithoutQuery.startsWith('file:')
    ? fileURLToPath(pathWithoutQuery)
    : pathWithoutQuery
  const relativeToFrontend = path.relative(frontendRoot, filesystemPath)
  return (
    relativeToFrontend === '' ||
    (!relativeToFrontend.startsWith('..') && !path.isAbsolute(relativeToFrontend))
  )
}

/**
 * `@/…` cannot be a static `resolve.alias` entry. Vite applies those aliases
 * before user plugins (and natively during `vite build`), with no importer, so
 * every `@/` would point at this package. Wallet files pulled into the privacy
 * page — `LegalEntityFields`, `DesignCard` — mean `frontend/src` instead.
 */
function resolveAtAlias(): Plugin {
  return {
    name: 'resolve-at-alias',
    enforce: 'pre',
    resolveId(source, importer, options) {
      if (!source.startsWith('@/')) return null
      const pathInsideAlias = source.slice('@/'.length)
      const aliasRoot = importerIsInsideFrontend(importer) ? frontendSrc : projectRoot
      return this.resolve(path.resolve(aliasRoot, pathInsideAlias), importer, {
        ...options,
        skipSelf: true,
      })
    },
  }
}

export default defineConfig({
  define: {
    'import.meta.env.VITE_WALLET_APP_VERSION': JSON.stringify(walletAppVersion),
  },
  plugins: [resolveAtAlias(), react(), tailwindcss()],
  resolve: {
    dedupe: ['react', 'react-dom', 'clsx', 'tailwind-merge'],
    alias: {
      '@shared': path.resolve(projectRoot, '../frontend/shared'),
      '@legal-entity-fields': path.resolve(
        projectRoot,
        '../frontend/src/components/LegalEntityFields.tsx',
      ),
      '@legal-entity': path.resolve(
        projectRoot,
        '../frontend/src/legal-entity/legal-entity.ts',
      ),
      react: reactRoot,
      'react-dom': reactDomRoot,
      'react/jsx-runtime': path.join(reactRoot, 'jsx-runtime.js'),
      'react/jsx-dev-runtime': path.join(reactRoot, 'jsx-dev-runtime.js'),
      clsx: clsxRoot,
      'tailwind-merge': tailwindMergeRoot,
    },
  },
  build: {
    rollupOptions: {
      input: {
        main: path.resolve(projectRoot, 'index.html'),
        install: path.resolve(projectRoot, 'install.html'),
        privacy: path.resolve(projectRoot, 'privacy.html'),
      },
    },
  },
  server: {
    hmr: process.env.DISABLE_HMR !== 'true',
  },
});
