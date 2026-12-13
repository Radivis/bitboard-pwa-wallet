/**
 * Freeze a prose diff of the privacy policy against a git baseline (default `main`).
 *
 *   npm run generate:privacy-diff
 *   npm run generate:privacy-diff -- --baseline <ref>
 *   npm run generate:privacy-diff -- --check
 *
 * The old side is the file at that commit, including renames (for example
 * frontend/common/privacy → frontend/shared/privacy). A missing path with no
 * rename is a new file.
 *
 * `--check` rebuilds from the commit SHA stored in the snapshot and exits non-zero
 * when the working tree would produce a different file. Do not run this from
 * `npm run build`: after the revision is on main, a live diff against main is empty.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { extractPrivacyPolicyProse } from './privacy-policy-prose.mjs'

const scriptDirectory = dirname(fileURLToPath(import.meta.url))
const repoRoot = join(scriptDirectory, '..', '..')

const ENTITY_RELATIVE_PATH = 'frontend/src/legal-entity/entity.json'
const SNAPSHOT_RELATIVE_PATH = 'frontend/src/pages/privacy/generated/privacy-policy-prose-diff.ts'

const LOCALES = [
  {
    id: 'en',
    sourceRelativePath: 'frontend/shared/privacy/PrivacyPolicyEn.tsx',
    diffLabel: 'Privacy policy (English).txt',
  },
  {
    id: 'de',
    sourceRelativePath: 'frontend/shared/privacy/PrivacyPolicyDe.tsx',
    diffLabel: 'Datenschutzerklärung.txt',
  },
]

const BASELINE_SHA_PATTERN = /export const privacyPolicyProseDiffBaselineSha = "([0-9a-f]{40})"/

function parseArgs(argv) {
  let baseline = 'main'
  let check = false
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--check') {
      check = true
      continue
    }
    if (arg === '--baseline') {
      const ref = argv[index + 1]
      if (!ref || ref.startsWith('--')) {
        throw new Error('--baseline requires a git ref')
      }
      baseline = ref
      index += 1
      continue
    }
    throw new Error(`Unknown argument ${arg}`)
  }
  if (check && argv.includes('--baseline')) {
    throw new Error('--check uses the snapshot baseline and does not take --baseline')
  }
  return { baseline, check }
}

function resolveCommitSha(ref) {
  return execFileSync('git', ['rev-parse', '--verify', `${ref}^{commit}`], {
    cwd: repoRoot,
    encoding: 'utf8',
  }).trim()
}

function gitPathExists(rev, relativePath) {
  const result = spawnSync('git', ['cat-file', '-e', `${rev}:${relativePath}`], {
    cwd: repoRoot,
    encoding: 'utf8',
  })
  return result.status === 0
}

function readGitPath(rev, relativePath) {
  if (!gitPathExists(rev, relativePath)) return null
  return execFileSync('git', ['show', `${rev}:${relativePath}`], {
    cwd: repoRoot,
    encoding: 'utf8',
    maxBuffer: 20 * 1024 * 1024,
  })
}

/**
 * Path of a working-tree file at the baseline commit.
 * Follows renames (common/privacy → shared/privacy) so a moved policy is not an empty old side.
 */
function pathAtBaseline(baselineSha, currentRelativePath) {
  if (gitPathExists(baselineSha, currentRelativePath)) return currentRelativePath
  const history = execFileSync(
    'git',
    [
      'log',
      '--follow',
      '--name-status',
      '--pretty=format:',
      `${baselineSha}..HEAD`,
      '--',
      currentRelativePath,
    ],
    { cwd: repoRoot, encoding: 'utf8' },
  )
  let baselinePath = currentRelativePath
  for (const line of history.split('\n')) {
    const rename = line.match(/^R\d+\t(.+)\t(.+)$/)
    if (rename && rename[2] === baselinePath) {
      baselinePath = rename[1]
      continue
    }
    const addition = line.match(/^A\t(.+)$/)
    if (addition && addition[1] === baselinePath) return null
  }
  if (gitPathExists(baselineSha, baselinePath)) return baselinePath
  return null
}

function readLegalEntity(jsonText, description) {
  let value
  try {
    value = JSON.parse(jsonText)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(`Could not parse ${description}: ${message}`, { cause: error })
  }
  if (value == null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${description} must be a JSON object`)
  }
  return value
}

function proseForSource(sourceText, entity) {
  if (sourceText.trim() === '') return ''
  return extractPrivacyPolicyProse(sourceText, entity)
}

function unifiedDiff(oldText, newText, label) {
  if (oldText === newText) return ''
  const directory = mkdtempSync(join(tmpdir(), 'privacy-policy-diff-'))
  const oldPath = join(directory, 'old.txt')
  const newPath = join(directory, 'new.txt')
  try {
    writeFileSync(oldPath, oldText, { mode: 0o644 })
    writeFileSync(newPath, newText, { mode: 0o644 })
    return runGitDiff(oldPath, newPath, label)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

function runGitDiff(oldPath, newPath, label) {
  const args = [
    '--no-pager',
    '-c',
    'core.quotepath=false',
    'diff',
    '--no-index',
    '--no-color',
    '--no-ext-diff',
    '--diff-algorithm=myers',
    '--abbrev=40',
    '--unified=3',
    oldPath,
    newPath,
  ]
  let diffText
  try {
    diffText = execFileSync('git', args, {
      cwd: repoRoot,
      encoding: 'utf8',
      maxBuffer: 20 * 1024 * 1024,
    })
  } catch (error) {
    const status = error && typeof error === 'object' && 'status' in error ? error.status : undefined
    const stdout = error && typeof error === 'object' && 'stdout' in error ? error.stdout : ''
    diffText = typeof stdout === 'string' ? stdout : Buffer.from(stdout ?? []).toString('utf8')
    if (status !== 1) throw error
  }
  return relabelDiffPaths(diffText, label)
}

/** This git build has no `diff --label`. Rename paths only in the file header. */
function relabelDiffPaths(diffText, label) {
  const lines = diffText.split('\n')
  const relabeled = []
  let stillInHeader = true
  for (const line of lines) {
    if (stillInHeader && line.startsWith('@@')) stillInHeader = false
    if (!stillInHeader) {
      relabeled.push(line)
      continue
    }
    if (line.startsWith('diff --git ')) {
      relabeled.push(`diff --git a/${label} b/${label}`)
      continue
    }
    if (line.startsWith('--- ')) {
      relabeled.push(`--- a/${label}`)
      continue
    }
    if (line.startsWith('+++ ')) {
      relabeled.push(`+++ b/${label}`)
      continue
    }
    relabeled.push(line)
  }
  return relabeled.join('\n')
}

function buildSnapshot(baselineRef) {
  const baselineSha = resolveCommitSha(baselineRef)
  const currentEntity = readLegalEntity(
    readFileSync(join(repoRoot, ENTITY_RELATIVE_PATH), 'utf8'),
    ENTITY_RELATIVE_PATH,
  )
  const baselineEntityPath = pathAtBaseline(baselineSha, ENTITY_RELATIVE_PATH)
  const baselineEntityText = baselineEntityPath == null ? null : readGitPath(baselineSha, baselineEntityPath)
  const baselineEntity =
    baselineEntityText == null
      ? null
      : readLegalEntity(baselineEntityText, `${baselineSha}:${baselineEntityPath}`)

  const diffsByLocale = {}
  for (const locale of LOCALES) {
    const currentSource = readFileSync(join(repoRoot, locale.sourceRelativePath), 'utf8')
    const baselineSourcePath = pathAtBaseline(baselineSha, locale.sourceRelativePath)
    const baselineSource = baselineSourcePath == null ? '' : (readGitPath(baselineSha, baselineSourcePath) ?? '')
    const oldProse = proseForSource(baselineSource, baselineEntity)
    const newProse = proseForSource(currentSource, currentEntity)
    diffsByLocale[locale.id] = unifiedDiff(oldProse, newProse, locale.diffLabel)
  }
  return { baselineSha, diffsByLocale }
}

function toTemplateLiteral(value) {
  const escaped = value.replaceAll('\\', '\\\\').replaceAll('`', '\\`').replaceAll('${', '\\${')
  return `\`${escaped}\``
}

function renderSnapshot({ baselineSha, diffsByLocale }) {
  const englishDiff = diffsByLocale.en === '' ? "''" : toTemplateLiteral(diffsByLocale.en)
  const germanDiff = diffsByLocale.de === '' ? "''" : toTemplateLiteral(diffsByLocale.de)
  return [
    '// Generated by frontend/scripts/generate-privacy-policy-diff.mjs. Do not edit.',
    `export const privacyPolicyProseDiffBaselineSha = ${JSON.stringify(baselineSha)}`,
    '',
    'export const privacyPolicyProseDiffByLocale = {',
    `  en: ${englishDiff},`,
    `  de: ${germanDiff},`,
    '} as const',
    '',
  ].join('\n')
}

function readStoredBaselineSha() {
  const snapshotPath = join(repoRoot, SNAPSHOT_RELATIVE_PATH)
  let existing
  try {
    existing = readFileSync(snapshotPath, 'utf8')
  } catch {
    throw new Error(`Missing ${SNAPSHOT_RELATIVE_PATH}. Run npm run generate:privacy-diff`)
  }
  const match = existing.match(BASELINE_SHA_PATTERN)
  if (!match) {
    throw new Error(`${SNAPSHOT_RELATIVE_PATH} is missing privacyPolicyProseDiffBaselineSha`)
  }
  return { existing, baselineSha: match[1] }
}

function main() {
  const args = parseArgs(process.argv.slice(2))
  const storedSnapshot = args.check ? readStoredBaselineSha() : null
  const baselineRef = storedSnapshot ? storedSnapshot.baselineSha : args.baseline
  const rendered = renderSnapshot(buildSnapshot(baselineRef))
  if (storedSnapshot) {
    if (storedSnapshot.existing !== rendered) {
      console.error('Privacy policy prose diff snapshot is stale. Run npm run generate:privacy-diff')
      process.exitCode = 1
      return
    }
    console.log('Privacy policy prose diff snapshot matches the working tree.')
    return
  }
  const snapshotPath = join(repoRoot, SNAPSHOT_RELATIVE_PATH)
  mkdirSync(dirname(snapshotPath), { recursive: true })
  writeFileSync(snapshotPath, rendered)
  console.log(`Wrote ${SNAPSHOT_RELATIVE_PATH} (baseline ${resolveCommitSha(baselineRef)})`)
}

main()
