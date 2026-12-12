import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/** Repository root (`bitboard-pwa-wallet/`), two levels above `frontend/shared/`. */
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

/**
 * Bitcoin Codex release version. Single source of truth: repository root `VERSION` file
 * (synced into Cargo workspace and npm `package.json` files by `scripts/sync-version.mjs`).
 */
export function readBitcoinCodexVersion(): string {
  const raw = fs.readFileSync(path.join(repoRoot, 'VERSION'), 'utf8')
  const version = raw.trim()
  if (!version) {
    throw new Error('VERSION file is empty')
  }
  return version
}
