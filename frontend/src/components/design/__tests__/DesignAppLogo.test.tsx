import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import { DesignAppLogo } from '@/components/design/DesignAppLogo'

describe('DesignAppLogo', () => {
  it('uses theme tokens so the light and dark logo share one set of paths', () => {
    render(<DesignAppLogo />)
    const logo = document.querySelector('[data-slot="design-app-logo"]')
    expect(logo?.getAttribute('viewBox')).toBe('0 0 30 41')

    const paths = logo?.querySelectorAll('path')
    expect(paths).toHaveLength(5)
    expect(paths?.[0]?.getAttribute('d')).toMatch(/^M1\.99999 37/)
    expect(paths?.[0]?.getAttribute('class')).toContain('fill-[var(--design-text-regular)]')
    expect(paths?.[1]?.getAttribute('d')).toMatch(/^M4\.00004 36/)
    expect(paths?.[1]?.getAttribute('class')).toContain('fill-[var(--design-elevation-2)]')
    expect(paths?.[2]?.getAttribute('d')).toMatch(/^M2 34/)
    expect(paths?.[2]?.getAttribute('class')).toContain('fill-[var(--design-text-regular)]')
    expect(paths?.[3]?.getAttribute('d')).toMatch(/^M6 7/)
    expect(paths?.[3]?.getAttribute('class')).toContain('fill-[var(--design-elevation-5)]')
    expect(paths?.[4]?.getAttribute('d')).toMatch(/^M12\.4065 8\.35622/)
    expect(paths?.[4]?.getAttribute('class')).toContain('fill-[var(--design-special-bitcoin)]')
    expect(paths?.[4]?.getAttribute('class')).toContain('stroke-[var(--design-special-bitcoin-stroke)]')
    expect(paths?.[4]?.getAttribute('stroke-width')).toBe('2')
    expect(paths?.[4]?.getAttribute('paint-order')).toBe('stroke fill')
  })
})
