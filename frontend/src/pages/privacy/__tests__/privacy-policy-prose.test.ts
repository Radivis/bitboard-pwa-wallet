import { describe, expect, it } from 'vitest'
import { extractPrivacyPolicyProse } from '../../../../scripts/privacy-policy-prose.mjs'

const legalEntity = {
  name: 'Michael Hrenka',
  address: {
    careOf: 'c/o IP-Management #9796',
    street: 'Ludwig-Erhard-Straße 18',
    postalCode: '20459',
    locality: 'Hamburg',
    country: 'Germany',
  },
  email: 'michael.hrenka@protonmail.com',
}

const policySource = `
export function Policy() {
  return (
    <>
      <h2>2. Hosting</h2>
      <p>
        Delivered via <strong>Vercel</strong> (
        <strong>Vercel Inc.</strong>, USA) for Second&apos;s app.
      </p>
      <p>
        See the{' '}
        <a href="https://vercel.com/legal/privacy-policy">
          Vercel Privacy Policy
        </a>
        .
      </p>
      <ul>
        <li>
          <strong>Access</strong> (Art. 15 GDPR),
        </li>
      </ul>
      <LegalEntityFields entity={legalEntity} className="mb-3" />
    </>
  )
}
`

describe('extractPrivacyPolicyProse', () => {
  it('collapses paragraph whitespace, keeps link targets, list items, and the legal entity', () => {
    expect(extractPrivacyPolicyProse(policySource, legalEntity)).toBe(
      [
        '2. Hosting',
        "Delivered via Vercel ( Vercel Inc., USA) for Second's app.",
        'See the Vercel Privacy Policy (https://vercel.com/legal/privacy-policy) .',
        '- Access (Art. 15 GDPR),',
        [
          'Michael Hrenka',
          'c/o IP-Management #9796',
          'Ludwig-Erhard-Straße 18',
          '20459 Hamburg',
          'Germany',
          'michael.hrenka@protonmail.com',
        ].join('\n'),
      ].join('\n\n') + '\n',
    )
  })

  it('rejects LegalEntityFields bound to something other than legalEntity', () => {
    const wrongBinding = policySource.replace('entity={legalEntity}', 'entity={otherEntity}')
    expect(() => extractPrivacyPolicyProse(wrongBinding, legalEntity)).toThrow(
      'LegalEntityFields must be called with entity={legalEntity}',
    )
  })
})
