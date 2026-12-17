import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { DesignBadge } from '@/components/design/DesignBadge'

describe('DesignBadge', () => {
  it('renders a label with the tag chrome and no interaction fills', () => {
    render(<DesignBadge>Taproot</DesignBadge>)
    const badge = screen.getByText('Taproot')
    expect(badge).toHaveAttribute('data-slot', 'design-badge')
    expect(badge.className).toContain('rounded-[12px]')
    expect(badge.className).toContain('h-6')
    expect(badge.className).not.toContain('hover:bg-[var(--design-nav-background-hover)]')
    expect(badge.className).not.toContain('active:bg-[var(--design-nav-background-active)]')
    expect(badge.className).not.toContain('focus-visible:ring-2')
  })

  it('renders an optional icon', () => {
    render(<DesignBadge icon={<span data-testid="icon" />}>Dead</DesignBadge>)
    expect(screen.getByText('Dead')).toContainElement(screen.getByTestId('icon'))
  })
})
