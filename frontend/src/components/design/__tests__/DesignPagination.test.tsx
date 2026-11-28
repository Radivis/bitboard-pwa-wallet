import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DesignPagination } from '@/components/design/DesignPagination'

function renderPagination(page: number, totalPages = 5, ariaLabel?: string) {
  const onPageChange = vi.fn()
  render(
    <DesignPagination
      page={page}
      totalPages={totalPages}
      ariaLabel={ariaLabel}
      onPageChange={onPageChange}
    />,
  )
  return { onPageChange }
}

function pageNumberField() {
  return screen.getByRole('spinbutton', { name: 'Page' })
}

describe('DesignPagination', () => {
  it('labels the current page and keeps every step control available', () => {
    renderPagination(2)

    expect(screen.getByRole('navigation', { name: 'Page' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Page 2 of 5' })).toHaveTextContent('2 of 5')
    expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'First page' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Next page' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Last page' })).toBeEnabled()
  })

  it('names the navigation landmark from ariaLabel', () => {
    renderPagination(1, 3, 'Transaction activity page')

    expect(
      screen.getByRole('navigation', { name: 'Transaction activity page' }),
    ).toBeInTheDocument()
  })

  it('disables the previous cluster on the first page', () => {
    renderPagination(1)

    const firstPage = screen.getByRole('button', { name: 'First page' })
    const previousPage = screen.getByRole('button', { name: 'Previous page' })
    expect(firstPage).toBeDisabled()
    expect(previousPage).toBeDisabled()
    expect(firstPage.className).toContain('disabled:opacity-50')
    expect(screen.getByRole('button', { name: 'Next page' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Last page' })).toBeEnabled()
  })

  it('disables the next cluster on the last page', () => {
    renderPagination(5)

    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Last page' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'First page' })).toBeEnabled()
  })

  it('keeps the closed trigger on the nav-button background', () => {
    renderPagination(2)

    const trigger = screen.getByRole('button', { name: 'Page 2 of 5' })
    expect(trigger.className).toContain('bg-[var(--design-nav-background)]')
    expect(trigger.className).toContain('hover:bg-[var(--design-nav-background-hover)]')
    expect(trigger.className).not.toContain('--design-nav-background-active')
    expect(trigger.className).not.toContain('--design-elevation-1')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })

  it('opens a nav-button menu and selects a page', async () => {
    const user = userEvent.setup()
    const { onPageChange } = renderPagination(2)

    await user.click(screen.getByRole('button', { name: 'Page 2 of 5' }))

    const trigger = screen.getByRole('button', { name: 'Page 2 of 5' })
    expect(trigger.className).toContain('bg-[var(--design-nav-background-active)]')
    expect(trigger.className).toContain('ring-[var(--design-accent-primary-active)]')
    expect(trigger.className).not.toContain('--design-elevation-1')

    const menu = screen.getByRole('listbox', { name: 'Page' })
    expect(menu.parentElement?.className).toContain('bg-[var(--design-elevation-drawer)]')
    expect(menu.parentElement?.className).toContain('backdrop-blur-[5px]')
    expect(menu.parentElement?.className).not.toContain('--design-nav-background')
    expect(menu.className).toContain('p-1')

    const currentPage = screen.getByRole('option', { name: '2 of 5' })
    const otherPage = screen.getByRole('option', { name: '4 of 5' })
    expect(currentPage).toHaveAttribute('aria-selected', 'true')
    expect(currentPage.className).toContain('bg-[var(--design-nav-background-active)]')
    expect(currentPage.className).toContain('ring-[var(--design-accent-primary-active)]')
    expect(otherPage.className).toContain('bg-[var(--design-nav-background)]')
    expect(otherPage.className).toContain('hover:bg-[var(--design-nav-background-hover)]')
    expect(otherPage.className).not.toContain('--design-elevation-1')

    await user.click(otherPage)

    expect(onPageChange).toHaveBeenCalledWith(4)
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })

  it('closes the menu when escape is pressed', async () => {
    const user = userEvent.setup()
    renderPagination(2)

    await user.click(screen.getByRole('button', { name: 'Page 2 of 5' }))
    expect(screen.getByRole('listbox')).toBeInTheDocument()

    await user.keyboard('{Escape}')

    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })

  it('uses a number field once there are six pages', () => {
    renderPagination(2, 6)

    const pageNumber = pageNumberField()
    expect(pageNumber).toHaveValue(2)
    expect(pageNumber).toHaveAttribute('min', '1')
    expect(pageNumber).toHaveAttribute('max', '6')
    expect(pageNumber).toHaveAttribute('inputMode', 'numeric')
    expect(screen.getByText('of 6').id).toBe(pageNumber.getAttribute('aria-describedby'))
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Page 2 of 6' })).not.toBeInTheDocument()
  })

  it('applies a typed page on enter and clamps it to the ends', async () => {
    const user = userEvent.setup()
    const { onPageChange } = renderPagination(2, 8)
    const pageNumber = pageNumberField()

    await user.clear(pageNumber)
    await user.type(pageNumber, '4')
    expect(onPageChange).not.toHaveBeenCalled()

    await user.keyboard('{Enter}')
    expect(onPageChange).toHaveBeenCalledTimes(1)
    expect(onPageChange).toHaveBeenCalledWith(4)

    await user.clear(pageNumber)
    await user.type(pageNumber, '99')
    await user.keyboard('{Enter}')
    expect(onPageChange).toHaveBeenCalledTimes(2)
    expect(onPageChange).toHaveBeenLastCalledWith(8)

    await user.clear(pageNumber)
    await user.type(pageNumber, '0')
    await user.keyboard('{Enter}')
    expect(onPageChange).toHaveBeenCalledTimes(3)
    expect(onPageChange).toHaveBeenLastCalledWith(1)
  })

  it('applies a typed page when the field loses focus', async () => {
    const user = userEvent.setup()
    const { onPageChange } = renderPagination(2, 8)
    const pageNumber = pageNumberField()

    await user.clear(pageNumber)
    await user.type(pageNumber, '5')
    await user.tab()

    expect(onPageChange).toHaveBeenCalledTimes(1)
    expect(onPageChange).toHaveBeenCalledWith(5)
  })

  it('restores the current page when the draft is empty or not digits', async () => {
    const user = userEvent.setup()
    const { onPageChange } = renderPagination(2, 8)
    const pageNumber = pageNumberField()

    await user.clear(pageNumber)
    await user.tab()
    expect(onPageChange).not.toHaveBeenCalled()
    expect(pageNumber).toHaveValue(2)

    await user.clear(pageNumber)
    await user.type(pageNumber, '1.5')
    await user.tab()
    expect(onPageChange).not.toHaveBeenCalled()
    expect(pageNumber).toHaveValue(2)
  })

  it('discards an uncommitted page when a step button is clicked', async () => {
    const user = userEvent.setup()
    const { onPageChange } = renderPagination(2, 8)
    const pageNumber = pageNumberField()

    await user.clear(pageNumber)
    await user.type(pageNumber, '6')
    await user.click(screen.getByRole('button', { name: 'Next page' }))

    expect(onPageChange).toHaveBeenCalledTimes(1)
    expect(onPageChange).toHaveBeenCalledWith(3)
    expect(pageNumber).toHaveValue(2)
  })

  it('resets the number field when the page changes', () => {
    const onPageChange = vi.fn()
    const { rerender } = render(
      <DesignPagination page={2} totalPages={8} onPageChange={onPageChange} />,
    )

    expect(pageNumberField()).toHaveValue(2)

    rerender(<DesignPagination page={5} totalPages={8} onPageChange={onPageChange} />)

    expect(pageNumberField()).toHaveValue(5)
  })
})
