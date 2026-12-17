import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { DifferenceCard } from '@/components/design/DifferenceCard'

describe('DifferenceCard', () => {
  it('centers the setting and places the previous value left of the new value', () => {
    render(
      <DifferenceCard
        title="Session duration (seconds)"
        previousValue="600"
        nextValue="900"
      />,
    )

    const heading = screen.getByRole('heading', { name: 'Session duration (seconds)' })
    expect(heading.className).toContain('text-center')
    expect(heading.className).toContain('design-type-metadata')

    const card = heading.closest('[data-slot="design-card"]')
    expect(card?.className).toContain('--design-status-warning-surface')
    expect(card?.className).not.toContain('--design-surface-card')
    expect(card?.className).toContain('shadow-[var(--design-card-shadow)]')
    expect(card?.getAttribute('data-elevation')).toBe('1')

    const oldHeading = screen.getByRole('heading', { name: 'old' })
    const newHeading = screen.getByRole('heading', { name: 'new' })
    expect(oldHeading.className).toContain('design-type-metadata')
    expect(newHeading.className).toContain('design-type-metadata')
    expect(oldHeading.compareDocumentPosition(newHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    const previousValue = screen.getByText('600')
    const nextValue = screen.getByText('900')
    expect(oldHeading.compareDocumentPosition(previousValue) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(newHeading.compareDocumentPosition(nextValue) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(
      previousValue.compareDocumentPosition(nextValue) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(previousValue.closest('.grid')?.className).toContain('grid-cols-2')
  })
})
