import { describe, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'react'
import userEvent from '@testing-library/user-event'
import { fireEvent, screen } from '@testing-library/react'
import { renderWithProviders } from '@/test-utils/test-providers'
import {
  LabManualTransactionCard,
  LabRandomTransactionCard,
} from '@/components/lab/MakeTransaction'
import { LAB_MAX_RANDOM_ENTITY_TRANSACTIONS } from '@/lib/lab/lab-random-limits'

function buildManualProps(
  overrides?: Partial<ComponentProps<typeof LabManualTransactionCard>>,
) {
  return {
    fromAddress: '',
    setFromAddress: vi.fn(),
    toAddress: '',
    setToAddress: vi.fn(),
    amountSats: '',
    setAmountSats: vi.fn(),
    feeRate: '1',
    setFeeRate: vi.fn(),
    onSend: vi.fn(),
    sending: false,
    onClearForm: vi.fn(),
    hasMinedBlocks: true,
    ...overrides,
  }
}

function buildRandomProps(
  overrides?: Partial<ComponentProps<typeof LabRandomTransactionCard>>,
) {
  return {
    randomTransactionCount: '1',
    setRandomTransactionCount: vi.fn(),
    onCreateRandomTransactions: vi.fn(),
    creatingRandomTransactions: false,
    randomBatchProgress: null,
    labEntitiesCount: 1,
    hasMinedBlocks: true,
    ...overrides,
  }
}

describe('LabManualTransactionCard', () => {
  it('shows the send form without a separate make-transaction step', () => {
    renderWithProviders(<LabManualTransactionCard {...buildManualProps()} />)

    expect(screen.getByText('Create Manual Transaction')).toBeInTheDocument()
    expect(screen.getByLabelText('From address')).toBeInTheDocument()
    expect(screen.getByLabelText('To address')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Make transaction' })).not.toBeInTheDocument()
  })

  it('when no blocks mined yet, shows warning and disables Send', () => {
    renderWithProviders(
      <LabManualTransactionCard {...buildManualProps({ hasMinedBlocks: false })} />,
    )

    expect(
      screen.getByText(/No coins exist yet\. Please mine some blocks on the/i),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Blocks page' })).toHaveAttribute('href', '/lab/blocks')
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
  })

  it('disables Send when sendDisabledFromDeadEntity is true', () => {
    const onSend = vi.fn()
    renderWithProviders(
      <LabManualTransactionCard
        {...buildManualProps({
          onSend,
          sendDisabledFromDeadEntity: true,
          deadFromEntityDisplayName: 'Corpse',
        })}
      />,
    )

    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
    expect(
      screen.getByText(/This address belongs to DEAD lab entity Corpse/i),
    ).toBeInTheDocument()
  })

  it('clears the draft when Cancel is pressed', async () => {
    const user = userEvent.setup()
    const onClearForm = vi.fn()
    renderWithProviders(<LabManualTransactionCard {...buildManualProps({ onClearForm })} />)

    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onClearForm).toHaveBeenCalledTimes(1)
  })
})

describe('LabRandomTransactionCard', () => {
  it('shows mining hint and disables random button when no entities exist', () => {
    renderWithProviders(<LabRandomTransactionCard {...buildRandomProps({ labEntitiesCount: 0 })} />)

    expect(
      screen.getByText('Mining a block to a name enables random transactions.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Make random transaction' })).toBeDisabled()
    expect(
      screen.getByText(
        'Randomly generated transactions will always be between Lab entities, and never involve your Labnet wallet.',
      ),
    ).toBeInTheDocument()
    expect(document.querySelector('[data-infomode-id="lab-random-transactions-button"]')).not.toBeNull()
  })

  it('when no blocks mined yet, shows warning and disables the random controls', () => {
    renderWithProviders(
      <LabRandomTransactionCard {...buildRandomProps({ hasMinedBlocks: false, labEntitiesCount: 2 })} />,
    )

    expect(
      screen.getByText(/No coins exist yet\. Please mine some blocks on the/i),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Blocks page' })).toHaveAttribute('href', '/lab/blocks')
    expect(screen.getByRole('button', { name: 'Make random transaction' })).toBeDisabled()
    expect(screen.getByLabelText('Number of random transactions')).toBeDisabled()
    expect(
      screen.queryByText('Mining a block to a name enables random transactions.'),
    ).not.toBeInTheDocument()
  })

  it('calls random transaction handler from the primary button', async () => {
    const user = userEvent.setup()
    const onCreateRandomTransactions = vi.fn()
    renderWithProviders(
      <LabRandomTransactionCard {...buildRandomProps({ onCreateRandomTransactions })} />,
    )

    const randomButton = screen.getByRole('button', { name: 'Make random transaction' })
    expect(randomButton).toHaveAttribute('data-type', 'primary')
    await user.click(randomButton)
    expect(onCreateRandomTransactions).toHaveBeenCalledTimes(1)
  })

  it('uses a plural label when more than one random transaction is selected', () => {
    renderWithProviders(
      <LabRandomTransactionCard {...buildRandomProps({ randomTransactionCount: '3' })} />,
    )
    expect(screen.getByRole('button', { name: 'Make random transactions' })).toBeInTheDocument()
  })

  it('caps random transaction count input at LAB_MAX_RANDOM_ENTITY_TRANSACTIONS', () => {
    renderWithProviders(<LabRandomTransactionCard {...buildRandomProps()} />)
    const input = screen.getByLabelText('Number of random transactions')
    expect(input).toHaveAttribute('max', String(LAB_MAX_RANDOM_ENTITY_TRANSACTIONS))
  })

  it('clamps random count on change when value exceeds max', () => {
    const setRandomTransactionCount = vi.fn()
    renderWithProviders(
      <LabRandomTransactionCard {...buildRandomProps({ setRandomTransactionCount })} />,
    )
    const input = screen.getByLabelText('Number of random transactions')
    fireEvent.change(input, { target: { value: '150' } })
    expect(setRandomTransactionCount).toHaveBeenCalledWith('100')
  })

  it('clamps random count on change when value is below min', () => {
    const setRandomTransactionCount = vi.fn()
    renderWithProviders(
      <LabRandomTransactionCard {...buildRandomProps({ setRandomTransactionCount })} />,
    )
    const input = screen.getByLabelText('Number of random transactions')
    fireEvent.change(input, { target: { value: '0' } })
    expect(setRandomTransactionCount).toHaveBeenCalledWith('1')
  })

  it('shows conflict warning when random count exceeds lab entities', () => {
    renderWithProviders(
      <LabRandomTransactionCard
        {...buildRandomProps({ randomTransactionCount: '5', labEntitiesCount: 2 })}
      />,
    )
    expect(
      screen.getByText(/You chose more random transactions than there are lab entities/i),
    ).toBeInTheDocument()
  })

  it('does not show conflict warning when random count is at most lab entities', () => {
    renderWithProviders(
      <LabRandomTransactionCard
        {...buildRandomProps({ randomTransactionCount: '2', labEntitiesCount: 2 })}
      />,
    )
    expect(
      screen.queryByText(/You chose more random transactions than there are lab entities/i),
    ).not.toBeInTheDocument()
  })

  it('does not show conflict warning when there are no lab entities', () => {
    renderWithProviders(
      <LabRandomTransactionCard
        {...buildRandomProps({ randomTransactionCount: '10', labEntitiesCount: 0 })}
      />,
    )
    expect(
      screen.queryByText(/You chose more random transactions than there are lab entities/i),
    ).not.toBeInTheDocument()
  })

  it('shows rolling message and progress while creating random transactions', () => {
    renderWithProviders(
      <LabRandomTransactionCard
        {...buildRandomProps({
          creatingRandomTransactions: true,
          randomBatchProgress: { created: 2, total: 5 },
        })}
      />,
    )
    expect(
      screen.getByText('Rolling random transaction data and signing lab transactions'),
    ).toBeInTheDocument()
    expect(screen.getByText(/Created 2 of 5 random transactions/)).toBeInTheDocument()
  })
})
