import { describe, expect, it } from 'vitest'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithProviders } from '@/test-utils/test-providers'
import { LAB_DATA_BACKUP_DEVICE_NOTE } from '@/components/lab/lab-data-backup-copy'
import { ControlPage } from '@/pages/lab/ControlPage'

function controlSections() {
  return screen.getByRole('group', { name: 'Control sections' })
}

describe('ControlPage', () => {
  it('shows Lab Entities by default and hides Rules, Data, and Reset', () => {
    renderWithProviders(<ControlPage />)

    expect(screen.getByRole('heading', { name: 'Control' })).toBeInTheDocument()
    expect(within(controlSections()).getByRole('button', { name: 'Entities' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(screen.getByText('Lab Entities')).toBeInTheDocument()
    expect(screen.queryByText('No Proof of Work.')).not.toBeInTheDocument()
    expect(screen.queryByText('Edit Lab rules')).not.toBeInTheDocument()
    expect(screen.queryByText('Lab backups')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reset lab' })).not.toBeInTheDocument()
  })

  it('shows only the Rules card when Rules is selected', async () => {
    const user = userEvent.setup()
    renderWithProviders(<ControlPage />)

    await user.click(within(controlSections()).getByRole('button', { name: 'Rules' }))

    expect(screen.getByText('No Proof of Work.')).toBeInTheDocument()
    expect(screen.getByText('Edit Lab rules')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Apply limit' })).toHaveAttribute('data-type', 'secondary')
    const subsidyInput = screen.getByLabelText('Miner subsidy (sats)')
    const saveSubsidy = screen.getByRole('button', { name: 'Save new amount' })
    expect(saveSubsidy).toHaveAttribute('data-type', 'secondary')
    expect(
      subsidyInput.compareDocumentPosition(saveSubsidy) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Change to fixed amount' })).not.toBeInTheDocument()
    const halfSubsidy = screen.getByRole('button', { name: 'Half' })
    expect(halfSubsidy).toHaveAttribute('data-type', 'tertiary')
    expect(halfSubsidy).toBeEnabled()
    expect(screen.queryByText('Lab Entities')).not.toBeInTheDocument()
    expect(screen.queryByText('Lab backups')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reset lab' })).not.toBeInTheDocument()
  })

  it('shows Lab backups above Drastic Measures when Data is selected', async () => {
    const user = userEvent.setup()
    renderWithProviders(<ControlPage />)

    await user.click(within(controlSections()).getByRole('button', { name: 'Data' }))

    const backupsTitle = screen.getByText('Lab backups')
    const drasticMeasuresTitle = screen.getByText('Drastic Measures')
    expect(
      backupsTitle.compareDocumentPosition(drasticMeasuresTitle) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Export lab data' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Import lab backup' })).toBeInTheDocument()
    expect(screen.getByText(LAB_DATA_BACKUP_DEVICE_NOTE)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reset lab' })).toBeInTheDocument()
    expect(screen.queryByText('Lab Entities')).not.toBeInTheDocument()
    expect(screen.queryByText('No Proof of Work.')).not.toBeInTheDocument()
  })
})
