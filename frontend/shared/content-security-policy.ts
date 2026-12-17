import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/** Browsers ignore this directive in a report-only policy and log an error for each document and worker. */
const UPGRADE_INSECURE_REQUESTS_DIRECTIVE = 'upgrade-insecure-requests'

type VercelHeader = { key: string; value: string }

type VercelHeaderRule = {
  source: string
  headers?: VercelHeader[]
}

/** Enforcing policy Vercel and `vite preview` send. Source of truth: `frontend/vercel.json`. */
export function readWalletContentSecurityPolicy(): string {
  const vercelConfigPath = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    '../vercel.json',
  )
  const vercelConfig = JSON.parse(fs.readFileSync(vercelConfigPath, 'utf8')) as {
    headers?: VercelHeaderRule[]
  }
  const globalHeaders = vercelConfig.headers?.find((rule) => rule.source === '/(.*)')?.headers
  const policy = globalHeaders?.find((header) => header.key === 'Content-Security-Policy')
  if (policy == null) {
    throw new Error('frontend/vercel.json is missing a global Content-Security-Policy')
  }
  return policy.value
}

/**
 * Report-only form of the wallet policy. Drops `upgrade-insecure-requests` because a
 * report-only policy must not rewrite request URLs, and Chrome logs an error every time
 * it parses that directive from `Content-Security-Policy-Report-Only`.
 */
export function contentSecurityPolicyForReportOnly(policy: string): string {
  return policy
    .split(';')
    .map((directive) => directive.trim())
    .filter(
      (directive) =>
        directive.length > 0 && directive.toLowerCase() !== UPGRADE_INSECURE_REQUESTS_DIRECTIVE,
    )
    .join('; ')
}

/** Policy the dev and Playwright servers send as `Content-Security-Policy-Report-Only`. */
export function readReportOnlyWalletContentSecurityPolicy(): string {
  return contentSecurityPolicyForReportOnly(readWalletContentSecurityPolicy())
}
