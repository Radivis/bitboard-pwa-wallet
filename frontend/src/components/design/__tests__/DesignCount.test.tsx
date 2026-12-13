import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { DesignCount } from '@/components/design/DesignCount'

describe('DesignCount', () => {
  it('hides a zero count, shows the number, and caps at 99+', () => {
    const { rerender } = render(<DesignCount unreadCount={0} />)
    expect(screen.queryByText('0')).not.toBeInTheDocument()
    expect(document.querySelector('[data-slot="design-count"]')).toBeNull()

    rerender(<DesignCount unreadCount={3} />)
    const three = screen.getByLabelText('3 unread')
    expect(three).toHaveTextContent('3')
    expect(three.className).toContain('design-type-metadata')
    expect(three.className).toContain('--design-status-warning-surface')
    expect(three.className).toContain('--design-status-warning-stroke')

    rerender(<DesignCount unreadCount={100} />)
    const capped = screen.getByLabelText('100 unread')
    expect(capped).toHaveTextContent('99+')
  })
})
