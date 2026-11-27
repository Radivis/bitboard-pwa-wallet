import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { DesignTag } from '@/components/design/DesignTag'

describe('DesignTag', () => {
  it('renders a label with the tag chrome', () => {
    render(<DesignTag>Bitcoin</DesignTag>)
    const tag = screen.getByText('Bitcoin')
    expect(tag).toHaveAttribute('data-slot', 'design-tag')
    expect(tag.className).toContain('rounded-[12px]')
    expect(tag.className).toContain('h-6')
  })

  it('keeps hover and active fills unless the tag is not interactive', () => {
    const { rerender } = render(<DesignTag>Bitcoin</DesignTag>)
    const tag = screen.getByText('Bitcoin')
    expect(tag.className).toContain('hover:bg-[var(--design-nav-background-hover)]')
    expect(tag.className).toContain('active:bg-[var(--design-nav-background-active)]')

    rerender(<DesignTag interactive={false}>Bitcoin</DesignTag>)
    expect(tag.className).not.toContain('hover:bg-[var(--design-nav-background-hover)]')
    expect(tag.className).not.toContain('active:bg-[var(--design-nav-background-active)]')
  })

  it('renders an optional icon', () => {
    render(<DesignTag icon={<span data-testid="icon" />}>Arkade</DesignTag>)
    expect(screen.getByText('Arkade')).toContainElement(screen.getByTestId('icon'))
  })

  it('renders as a link when asChild is set', () => {
    render(
      <DesignTag asChild>
        <a href="/library/tags?tag=bitcoin">Bitcoin</a>
      </DesignTag>,
    )
    const link = screen.getByRole('link', { name: 'Bitcoin' })
    expect(link).toHaveAttribute('href', '/library/tags?tag=bitcoin')
    expect(link).toHaveAttribute('data-slot', 'design-tag')
  })
})
