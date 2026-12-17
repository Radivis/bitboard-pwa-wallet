import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { LEGAL_LOCALE_STORAGE_KEY } from '@shared/legal-locale'
import { privacyPolicyProseDiffByLocale } from '@/pages/privacy/generated/privacy-policy-prose-diff'
import { PrivacyPolicyChangesPage } from '@/pages/privacy/PrivacyPolicyChangesPage'
import { PrivacyPolicyProseDiff } from '@/pages/privacy/PrivacyPolicyProseDiff'
import { useThemeStore } from '@/stores/themeStore'

vi.mock('@/db/storage-adapter', () => ({
  sqliteStorage: {
    getItem: async () => null,
    setItem: async () => undefined,
    removeItem: async () => undefined,
  },
}))

function changedProseLines(unifiedDiff: string, marker: '+' | '-'): string[] {
  return unifiedDiff.split('\n').filter((line) => line.startsWith(marker) && !line.startsWith(`${marker}${marker}${marker}`))
}

describe('PrivacyPolicyChangesPage', () => {
  beforeEach(() => {
    useThemeStore.setState({ themeMode: 'light' })
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: (query: string) => ({
        matches: false,
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }),
    })
  })

  it('diffs the wording against the policy that already existed on main', () => {
    for (const unifiedDiff of Object.values(privacyPolicyProseDiffByLocale)) {
      expect(unifiedDiff).not.toContain('@@ -0,0 ')
      expect(changedProseLines(unifiedDiff, '-').length).toBeGreaterThan(0)
      expect(changedProseLines(unifiedDiff, '+').length).toBeGreaterThan(0)
    }
  })

  it('shows the English summary and a diff2html view of the wording', () => {
    localStorage.setItem(LEGAL_LOCALE_STORAGE_KEY, 'en')
    render(<PrivacyPolicyChangesPage />)

    expect(screen.getByRole('heading', { name: 'December 2026 — Esplora fallback and LNURL-pay' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'December 2026 — Product notices' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Wording changes' })).toBeInTheDocument()
    expect(document.querySelector('.d2h-wrapper')).not.toBeNull()
    expect(document.querySelector('.d2h-file-diff.d2h-wrap-lines')).not.toBeNull()
    expect(document.querySelector('.d2h-file-name')?.textContent).toContain('Privacy policy (English).txt')
  })

  it('switches the summary and the wording diff with the privacy language control', async () => {
    const user = userEvent.setup()
    localStorage.setItem(LEGAL_LOCALE_STORAGE_KEY, 'en')
    render(<PrivacyPolicyChangesPage />)

    expect(screen.getByRole('group', { name: 'Privacy policy language' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'English' })).toHaveAttribute('aria-pressed', 'true')

    await user.click(screen.getByRole('button', { name: 'Deutsch' }))

    expect(screen.getByRole('heading', { name: 'Änderungen der Datenschutzerklärung' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Dezember 2026 — Esplora-Fallback und LNURL-pay' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Dezember 2026 — Produktmitteilungen' })).toBeInTheDocument()
    expect(document.querySelector('.d2h-file-name')?.textContent).toContain('Datenschutzerklärung.txt')
    expect(localStorage.getItem(LEGAL_LOCALE_STORAGE_KEY)).toBe('de')
  })

  it('shows the German summary and a diff2html view of the wording', () => {
    localStorage.setItem(LEGAL_LOCALE_STORAGE_KEY, 'de')
    render(<PrivacyPolicyChangesPage />)

    expect(screen.getByRole('heading', { name: 'Dezember 2026 — Esplora-Fallback und LNURL-pay' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Dezember 2026 — Produktmitteilungen' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Änderungen im Wortlaut' })).toBeInTheDocument()
    expect(document.querySelector('.d2h-wrapper')).not.toBeNull()
    expect(document.querySelector('.d2h-file-name')?.textContent).toContain('Datenschutzerklärung.txt')
  })

  it('shows a sentence when that language has no wording diff', () => {
    const { unmount } = render(
      <PrivacyPolicyProseDiff locale="en" unifiedDiff="" colorScheme="light" />,
    )

    expect(screen.getByRole('heading', { name: 'Wording changes' })).toBeInTheDocument()
    expect(screen.getByText('No wording changes in this language.')).toBeInTheDocument()
    expect(document.querySelector('.d2h-wrapper')).toBeNull()
    unmount()

    render(<PrivacyPolicyProseDiff locale="de" unifiedDiff="  " colorScheme="dark" />)
    expect(screen.getByRole('heading', { name: 'Änderungen im Wortlaut' })).toBeInTheDocument()
    expect(screen.getByText('Keine Änderungen im Wortlaut in dieser Sprache.')).toBeInTheDocument()
  })
})
