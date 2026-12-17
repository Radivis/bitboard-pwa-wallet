import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { AddressType } from '@/lib/wallet/wallet-domain-types'
import { LabAddressTypeBadge } from '@/components/lab/LabAddressTypeBadge'
import { LabOwnerDisplayWithAddressType } from '@/components/lab/LabOwnerDisplayWithAddressType'
import { labEntityLabOwner } from '@/lib/lab/lab-owner'

const labFeatureState = vi.hoisted(() => ({
  isSegwitAddressesEnabled: true,
}))

vi.mock('@/stores/featureStore', () => ({
  useFeatureStore: (selector: (s: typeof labFeatureState) => unknown) =>
    selector(labFeatureState),
}))

describe('LabAddressTypeBadge', () => {
  beforeEach(() => {
    labFeatureState.isSegwitAddressesEnabled = true
  })

  it('renders SegWit for segwit address type', () => {
    render(<LabAddressTypeBadge addressType={AddressType.SegWit} />)
    expect(screen.getByText('SegWit')).toBeInTheDocument()
  })

  it('renders Taproot as a design badge', () => {
    render(<LabAddressTypeBadge addressType={AddressType.Taproot} />)
    const tag = screen.getByText('Taproot')
    expect(tag).toHaveAttribute('data-slot', 'design-badge')
    expect(tag.className).not.toContain('hover:bg-[var(--design-nav-background-hover)]')
  })

  it('renders nothing when SegWit addresses feature is off', () => {
    labFeatureState.isSegwitAddressesEnabled = false
    const { container } = render(<LabAddressTypeBadge addressType={AddressType.SegWit} />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('LabOwnerDisplayWithAddressType', () => {
  const wallets = [{ walletId: 1, name: 'Main', createdAt: new Date().toISOString() }]
  const entities = [
    {
      labEntityId: 1,
      entityName: 'Alice' as string | null,
      addressType: AddressType.SegWit,
    },
  ]

  beforeEach(() => {
    labFeatureState.isSegwitAddressesEnabled = true
  })

  it('shows name and SegWit badge for lab entity', () => {
    render(
      <LabOwnerDisplayWithAddressType
        owner={labEntityLabOwner(1)}
        wallets={wallets}
        entities={entities}
      />,
    )
    expect(screen.getByText('Alice')).toBeInTheDocument()
    expect(screen.getByText('SegWit')).toBeInTheDocument()
  })

  it('shows wallet name without address-type badge', () => {
    render(
      <LabOwnerDisplayWithAddressType
        owner={{ kind: 'wallet', walletId: 1 }}
        wallets={wallets}
        entities={entities}
      />,
    )
    expect(screen.getByText('Main')).toBeInTheDocument()
    expect(screen.queryByText('SegWit')).not.toBeInTheDocument()
  })
})
