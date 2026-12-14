import { html, type Diff2HtmlConfig } from 'diff2html'
import { ColorSchemeType } from 'diff2html/lib/types'
import 'diff2html/bundles/css/diff2html.min.css'
import type { LegalLocale } from '@shared/legal-locale'
import './privacy-policy-diff.css'

const privacyPolicyDiffOptions = {
  outputFormat: 'line-by-line',
  diffStyle: 'word',
  matching: 'words',
  drawFileList: false,
  wrapLines: true,
} satisfies Diff2HtmlConfig

const wordingChangesHeading = {
  de: 'Änderungen im Wortlaut',
  en: 'Wording changes',
} as const

const noWordingChangesMessage = {
  de: 'Keine Änderungen im Wortlaut in dieser Sprache.',
  en: 'No wording changes in this language.',
} as const

export function PrivacyPolicyProseDiff({
  locale,
  unifiedDiff,
  colorScheme,
}: {
  locale: LegalLocale
  unifiedDiff: string
  colorScheme: 'light' | 'dark'
}) {
  const heading = wordingChangesHeading[locale]
  return (
    <section className="space-y-4">
      <h2 className="text-[24px] leading-8 font-semibold">{heading}</h2>
      {unifiedDiff.trim() === '' ? (
        <p className="design-type-regular">{noWordingChangesMessage[locale]}</p>
      ) : (
        <div
          className="privacy-policy-diff"
          // `unifiedDiff` is the committed privacy-policy prose diff, not user or network input.
          // diff2html escapes that text and only adds its own tags for the table and word highlights.
          dangerouslySetInnerHTML={{
            // eslint-disable-next-line @typescript-eslint/naming-convention -- React markup slot
            __html: html(unifiedDiff, {
              ...privacyPolicyDiffOptions,
              colorScheme: colorScheme === 'dark' ? ColorSchemeType.DARK : ColorSchemeType.LIGHT,
            }),
          }}
        />
      )}
    </section>
  )
}
