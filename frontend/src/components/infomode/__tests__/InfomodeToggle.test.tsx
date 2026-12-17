import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { InfomodeToggle } from '@/components/infomode/InfomodeToggle'
import { INFOMODE_TOGGLE_TOAST_SESSION_KEY } from '@/lib/infomode/infomode-toggle-toast'
import { useInfomodeStore } from '@/stores/infomodeStore'

vi.mock('sonner', () => ({
  toast: { info: vi.fn() },
}))

describe('InfomodeToggle', () => {
  beforeEach(() => {
    useInfomodeStore.setState({ isActive: false, lightbulbSuppressionCue: 0 })
    sessionStorage.removeItem(INFOMODE_TOGGLE_TOAST_SESSION_KEY)
    vi.mocked(toast.info).mockClear()
  })

  it('follows the infomode store and toggles', async () => {
    const user = userEvent.setup()
    useInfomodeStore.setState({ isActive: true, lightbulbSuppressionCue: 2 })
    const { rerender } = render(<InfomodeToggle />)

    const activeToggle = screen.getByRole('button', { name: 'Turn off infomode' })
    expect(activeToggle).toHaveAttribute('data-status', 'active')
    expect(activeToggle.querySelector('.infomode-lightbulb-jitter--active')).toBeTruthy()

    useInfomodeStore.setState({ isActive: false, lightbulbSuppressionCue: 0 })
    rerender(<InfomodeToggle />)

    const inactiveToggle = screen.getByRole('button', { name: 'Turn on infomode' })
    expect(inactiveToggle).toHaveAttribute('data-status', 'inactive')

    await user.click(inactiveToggle)
    expect(useInfomodeStore.getState().isActive).toBe(true)
    expect(inactiveToggle).toHaveAttribute('data-status', 'active')
  })

  it('shows an explanation toast for the first two toggles only', async () => {
    const user = userEvent.setup()
    render(<InfomodeToggle />)

    await user.click(screen.getByRole('button', { name: 'Turn on infomode' }))
    expect(useInfomodeStore.getState().isActive).toBe(true)
    expect(toast.info).toHaveBeenCalledTimes(1)
    expect(toast.info).toHaveBeenLastCalledWith(
      'Infomode on',
      expect.objectContaining({ duration: 6_000 }),
    )

    await user.click(screen.getByRole('button', { name: 'Turn off infomode' }))
    expect(useInfomodeStore.getState().isActive).toBe(false)
    expect(toast.info).toHaveBeenCalledTimes(2)
    expect(toast.info).toHaveBeenLastCalledWith(
      'Infomode off',
      expect.objectContaining({ duration: 6_000 }),
    )

    await user.click(screen.getByRole('button', { name: 'Turn on infomode' }))
    expect(useInfomodeStore.getState().isActive).toBe(true)
    expect(toast.info).toHaveBeenCalledTimes(2)
  })
})