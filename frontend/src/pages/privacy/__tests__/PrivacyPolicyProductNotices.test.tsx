import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { PrivacyPolicyDe } from '@shared/privacy/PrivacyPolicyDe'
import { PrivacyPolicyEn } from '@shared/privacy/PrivacyPolicyEn'

describe('product notice privacy policy', () => {
  it('says turning announcements off hides notes that were already downloaded', () => {
    const { unmount } = render(<PrivacyPolicyEn />)
    expect(document.body).toHaveTextContent(
      'Turning Announcements off hides announcements already downloaded and stops requesting new ones.',
    )
    expect(document.body).not.toHaveTextContent('does not store those notes')
    unmount()

    render(<PrivacyPolicyDe />)
    expect(document.body).toHaveTextContent(
      'Wenn Sie Ankündigungen ausschalten, blendet die App bereits geladene Ankündigungen aus und fragt keine neuen ab.',
    )
    expect(document.body).not.toHaveTextContent('speichert die App solche Notizen nicht')
  })
})
