import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DesignTextarea } from '@/components/design/DesignTextarea'

function icon(name: string) {
  return document.querySelector(`.lucide-${name}`)
}

describe('DesignTextarea', () => {
  it('shows the placeholder pen on an empty field and the brush after text is entered', async () => {
    const user = userEvent.setup()

    function Field() {
      const [value, setValue] = useState('')
      return (
        <DesignTextarea
          aria-label="Seed Phrase"
          placeholder="Enter your seed words"
          rows={4}
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
      )
    }

    render(<Field />)
    const field = screen.getByRole('textbox', { name: 'Seed Phrase' })
    expect(field).toHaveAttribute('rows', '4')
    expect(field.className).toContain('placeholder:text-transparent')
    expect(document.querySelector('[data-slot="design-textarea"]')).toHaveAttribute(
      'data-status',
      'empty',
    )
    expect(icon('square-pen')).toBeInTheDocument()

    await user.type(field, 'one two')
    expect(field).toHaveValue('one two')
    expect(icon('square-pen')).not.toBeInTheDocument()
    expect(document.querySelector('[data-slot="design-textarea"]')).toHaveAttribute(
      'data-status',
      'filled',
    )

    await user.click(screen.getByRole('button', { name: 'Clear' }))
    expect(field).toHaveValue('')
    expect(icon('square-pen')).toBeInTheDocument()
  })

  it('hides the pen and brush when the field is disabled', () => {
    render(
      <DesignTextarea
        aria-label="Seed Phrase"
        placeholder="Enter your seed words"
        value="abandon abandon"
        disabled
        onChange={() => undefined}
      />,
    )
    expect(icon('square-pen')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Clear' })).not.toBeInTheDocument()
    expect(document.querySelector('[data-slot="design-textarea"]')).toHaveClass(
      'bg-[var(--design-input-disabled-background)]',
    )
  })
})
