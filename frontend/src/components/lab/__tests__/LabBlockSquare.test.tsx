import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import { renderWithProviders } from '@/test-utils/test-providers'
import { designTypeClassName } from '@/components/design/design-type'
import { LabBlockSquare } from '@/components/lab/LabBlockSquare'
import { labEntityLabOwner } from '@/lib/lab/lab-owner'

const designTokensPath = resolve(dirname(fileURLToPath(import.meta.url)), '../../../design-tokens.css')
const designTokens = readFileSync(designTokensPath, 'utf8')

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    Link: ({
      children,
      className,
    }: {
      children: React.ReactNode
      className?: string
    }) => (
      <div data-testid="mock-block-link" className={className}>
        {children}
      </div>
    ),
  }
})

const baseProps = {
  height: 3,
  txCount: 2,
  totalFeesSats: 500,
  netMovedSats: 100_000_000,
  minedOnUnix: 1_700_000_000,
  minedBy: labEntityLabOwner(1),
  wallets: [] as Array<{ walletId: number; name: string; createdAt: string }>,
  entities: [
    {
      labEntityId: 1,
      entityName: 'Alice',
      addressType: 'segwit',
    },
  ] as const,
}

describe('LabBlockSquare', () => {
  it('renders weight fill when limit and used weight are persisted', () => {
    renderWithProviders(
      <LabBlockSquare
        {...baseProps}
        blockWeightLimitWu={4000}
        nonCoinbaseWeightUsedWu={2000}
      />,
    )
    const fill = screen.getByTestId('lab-block-square-fill')
    expect(fill).toHaveStyle({ height: '50%' })
    expect(fill.className).toContain(
      'bg-[color-mix(in_srgb,var(--design-lab-block-weight-fill)_15%,transparent)]',
    )
    const square = fill.closest('[data-slot="design-lab-block-square"]')
    expect(square?.className).toContain('rounded-[20px]')
    expect(square?.querySelector('.p-3')).not.toBeNull()
  })

  it('does not render fill layer when weight limit is missing (legacy)', () => {
    renderWithProviders(
      <LabBlockSquare
        {...baseProps}
        blockWeightLimitWu={null}
        nonCoinbaseWeightUsedWu={null}
      />,
    )
    expect(screen.queryByTestId('lab-block-square-fill')).not.toBeInTheDocument()
    expect(document.querySelector('[data-slot="design-lab-block-square"]')).not.toBeNull()
  })

  it('right-aligns the fee and net-moved amounts with their units', () => {
    renderWithProviders(
      <LabBlockSquare
        {...baseProps}
        blockWeightLimitWu={4000}
        nonCoinbaseWeightUsedWu={2000}
      />,
    )

    const feesAmount = screen.getByText('Total fees').nextElementSibling
    const netMovedAmount = screen.getByText(/^Net moved/).nextElementSibling
    expect(feesAmount?.className).toContain('ml-auto')
    expect(feesAmount?.className).toContain('text-right')
    expect(netMovedAmount?.className).toContain('ml-auto')
    expect(netMovedAmount?.className).toContain('text-right')
  })

  it('shows the mined date and time in metadata type and the card description color', () => {
    renderWithProviders(
      <LabBlockSquare
        {...baseProps}
        blockWeightLimitWu={null}
        nonCoinbaseWeightUsedWu={null}
      />,
    )

    const minedOn = screen.getByText('Mined on date').parentElement?.parentElement
    expect(minedOn?.className).toContain(designTypeClassName.metadata)
    expect(minedOn?.className).toContain('text-[var(--design-text-card-description)]')

    const dateValue = screen.getByText('Mined on date').nextElementSibling
    const timeValue = screen.getByText('Mined on time').nextElementSibling
    expect(dateValue?.className).toContain('ml-auto')
    expect(dateValue?.className).toContain('text-right')
    expect(timeValue?.className).toContain('ml-auto')
    expect(timeValue?.className).toContain('text-right')
  })

  it('uses the relative elevation 1 and 2 shadow stacks', () => {
    const cardRulesStart = designTokens.indexOf('[data-slot="design-lab-block-square"]')
    const cardRules = designTokens.slice(cardRulesStart, designTokens.indexOf('[data-slot="design-library-list"]'))
    expect(cardRules).toContain('--design-elevation-1')
    expect(cardRules).toContain('--design-elevation-2')
    expect(cardRules).not.toContain('--design-elevation-3')
    expect(cardRules).toContain('0 1px 3px 1px rgb(0 0 0 / 0.15)')
    expect(cardRules).toContain('0 3px 8px 0 rgb(0 0 0 / 0.25)')
    expect(cardRules).toContain('inset 0 4px 7px 0 rgb(245 244 246 / 0.08)')
    expect(cardRules).toContain('0 2px 6px 2px rgb(0 0 0 / 0.15)')
    expect(cardRules).toContain('0 4px 10px 0 rgb(0 0 0 / 0.25)')
    expect(cardRules).toContain('inset 0 4px 9px 0 rgb(236 235 239 / 0.08)')
    expect(cardRules).not.toContain('0 5px 12px 0 rgb(0 0 0 / 0.25)')
    expect(cardRules).toContain('.group:hover [data-slot="design-lab-block-square"]')
    expect(cardRules).toContain('--design-lab-block-weight-fill: #E765E0')
    expect(cardRules).toContain('--design-lab-block-weight-fill: #C71FBE')
  })
})
