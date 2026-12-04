import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { ArticleSection } from '@/lib/library/article-shared'

describe('ArticleSection', () => {
  it('renders the title as a level-2 heading inside its own card', () => {
    render(
      <ArticleSection title="In a Nutshell">
        <p>A wallet holds keys.</p>
      </ArticleSection>,
    )

    const heading = screen.getByRole('heading', { level: 2, name: 'In a Nutshell' })
    const card = heading.closest('[data-slot="design-card"]')
    expect(card).not.toBeNull()

    const body = screen.getByText('A wallet holds keys.')
    expect(card).toContainElement(body)
    expect(body.closest('[data-slot="design-card-content"]')).toHaveClass(
      'text-[var(--design-text-card-description)]',
    )
  })
})
