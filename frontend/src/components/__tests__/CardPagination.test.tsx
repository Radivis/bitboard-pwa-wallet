import { describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import { renderWithProviders } from '@/test-utils/test-providers'
import { CardPagination } from '@/components/CardPagination'

describe('CardPagination', () => {
  it('renders children without navigator when totalCount <= pageSize', () => {
    renderWithProviders(
      <CardPagination totalCount={5} pageSize={20} pageIndex={0} onPageChange={vi.fn()}>
        <div>Page content</div>
      </CardPagination>,
    )
    expect(screen.getByText('Page content')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'First page' })).not.toBeInTheDocument()
  })

  it('shows pagination controls when totalCount exceeds pageSize', () => {
    renderWithProviders(
      <CardPagination totalCount={25} pageSize={20} pageIndex={0} onPageChange={vi.fn()}>
        <div>Page content</div>
      </CardPagination>,
    )
    expect(screen.getByText('Page content')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'First page' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Last page' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Page 1 of 2' })).toHaveTextContent('1 of 2')
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    const contentBeforeControls =
      screen.getByText('Page content').compareDocumentPosition(
        screen.getByRole('button', { name: 'First page' }),
      ) & Node.DOCUMENT_POSITION_FOLLOWING
    expect(contentBeforeControls).toBeTruthy()
  })

  it('places controls above the content when controlsPlacement is top', () => {
    renderWithProviders(
      <CardPagination
        totalCount={25}
        pageSize={20}
        pageIndex={0}
        onPageChange={vi.fn()}
        controlsPlacement="top"
      >
        <div>Page content</div>
      </CardPagination>,
    )
    const controlsBeforeContent =
      screen.getByRole('button', { name: 'First page' }).compareDocumentPosition(
        screen.getByText('Page content'),
      ) & Node.DOCUMENT_POSITION_FOLLOWING
    expect(controlsBeforeContent).toBeTruthy()
    const controls = screen
      .getByRole('button', { name: 'First page' })
      .closest('[data-slot="design-pagination"]')?.parentElement
    expect(controls?.className).not.toContain('border-t')
  })
})
