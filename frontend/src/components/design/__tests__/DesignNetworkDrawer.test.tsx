import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DesignNetworkDrawer, DESIGN_NETWORK_DRAWER_ID } from '@/components/design/DesignNetworkDrawer'
import { stubSelectorTrigger } from '@/components/design/__tests__/stub-selector-trigger'
import {
  DRAWER_ENTER_FROM_TOP_CLASS,
  DRAWER_EXIT_TO_TOP_CLASS,
} from '@/components/design/use-drawer-presence'
import { useFeatureStore } from '@/stores/featureStore'
import { useNetworkConnectivityStore } from '@/stores/networkConnectivityStore'
import { useWalletStore } from '@/stores/walletStore'

vi.mock('@/db/storage-adapter', () => ({
  sqliteStorage: {
    getItem: async () => null,
    setItem: async () => undefined,
    removeItem: async () => undefined,
  },
}))

describe('DesignNetworkDrawer', () => {
  beforeEach(() => {
    useWalletStore.setState({ networkMode: 'testnet', loadedDescriptorWallet: null })
    useFeatureStore.setState({ isRegtestModeEnabled: false })
    useNetworkConnectivityStore.setState({
      lastOnlineNetwork: 'signet',
      lastOfflineNetwork: 'lab',
    })
  })

  it('marks the committed network, lists Mutinynet, and omits disabled Regtest', async () => {
    const user = userEvent.setup()
    const onSelectNetwork = vi.fn()
    render(
      <DesignNetworkDrawer open onOpen={vi.fn()} onClose={vi.fn()} onSelectNetwork={onSelectNetwork} />,
    )

    expect(screen.getByRole('button', { name: 'Online' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Offline' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('button', { name: 'Testnet 4' })).toHaveAttribute('data-status', 'selected')
    expect(screen.getByRole('button', { name: 'Signet' })).toHaveAttribute('data-status', 'default')
    expect(screen.getByRole('button', { name: 'Mutinynet' })).toHaveAttribute('data-status', 'default')
    expect(screen.getByRole('button', { name: 'Labnet' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Regtest' })).not.toBeInTheDocument()
    expect(
      screen.queryByText('Network switching disabled in the Lab. Please move to another area, first.'),
    ).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Mutinynet' }))
    expect(onSelectNetwork).toHaveBeenCalledWith('mutinynet')
  })

  it('asks for the remembered network when the switch flips', async () => {
    const user = userEvent.setup()
    const onSelectNetwork = vi.fn()
    useNetworkConnectivityStore.setState({ lastOfflineNetwork: 'regtest' })
    render(
      <DesignNetworkDrawer open onOpen={vi.fn()} onClose={vi.fn()} onSelectNetwork={onSelectNetwork} />,
    )

    await user.click(screen.getByRole('button', { name: 'Offline' }))
    expect(onSelectNetwork).toHaveBeenCalledWith('lab')

    useFeatureStore.setState({ isRegtestModeEnabled: true })
    await user.click(screen.getByRole('button', { name: 'Offline' }))
    expect(onSelectNetwork).toHaveBeenCalledWith('regtest')

    await user.click(screen.getByRole('button', { name: 'Labnet' }))
    expect(onSelectNetwork).toHaveBeenCalledWith('lab')
  })

  it('keeps network choices available while a switch is already in progress', async () => {
    const user = userEvent.setup()
    const onSelectNetwork = vi.fn()
    render(
      <DesignNetworkDrawer
        open
        isSwitching
        statusLine="Loading Testnet 4…"
        onOpen={vi.fn()}
        onClose={vi.fn()}
        onSelectNetwork={onSelectNetwork}
      />,
    )

    expect(screen.getByRole('button', { name: 'Signet' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Online' })).toBeEnabled()
    expect(screen.getByText('Loading Testnet 4…')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Signet' }))
    expect(onSelectNetwork).toHaveBeenCalledWith('signet')
  })

  it('locks network buttons and Online while the user is in the Lab', async () => {
    const user = userEvent.setup()
    const onSelectNetwork = vi.fn()
    useWalletStore.setState({ networkMode: 'lab' })
    useFeatureStore.setState({ isRegtestModeEnabled: true })
    render(
      <DesignNetworkDrawer
        open
        networkSwitchingLocked
        onOpen={vi.fn()}
        onClose={vi.fn()}
        onSelectNetwork={onSelectNetwork}
      />,
    )

    for (const name of ['Mainnet', 'Testnet 4', 'Signet', 'Mutinynet', 'Labnet', 'Regtest', 'Online']) {
      const button = screen.getByRole('button', { name })
      expect(button).toBeDisabled()
      expect(button.className).toContain('disabled:pointer-events-none')
      expect(button.className).toContain('disabled:text-[var(--design-text-button-tertiary-disabled)]')
    }
    expect(screen.getByRole('button', { name: 'Offline' })).toBeEnabled()
    expect(
      screen.getByText('Network switching disabled in the Lab. Please move to another area, first.'),
    ).toHaveClass('text-[var(--design-status-warning-foreground)]')

    await user.click(screen.getByRole('button', { name: 'Offline' }))
    expect(onSelectNetwork).not.toHaveBeenCalled()
  })

  it('enters from the top and retracts upward', async () => {
    const user = userEvent.setup()
    function ClosingDrawer() {
      const [open, setOpen] = useState(true)
      return (
        <>
          <button type="button" onClick={() => setOpen(false)}>
            Close network
          </button>
          <DesignNetworkDrawer
            open={open}
            onOpen={() => setOpen(true)}
            onClose={() => setOpen(false)}
            onSelectNetwork={vi.fn()}
          />
        </>
      )
    }
    render(<ClosingDrawer />)

    const panel = screen.getByRole('dialog', { name: 'Network' })
    expect(panel).toHaveAttribute('data-motion', 'enter')
    expect(panel).toHaveClass(DRAWER_ENTER_FROM_TOP_CLASS)

    await user.click(screen.getByRole('button', { name: 'Close network' }))

    const exitingPanel = document.getElementById(DESIGN_NETWORK_DRAWER_ID)
    expect(exitingPanel).toHaveAttribute('data-motion', 'exit')
    expect(exitingPanel).toHaveClass(DRAWER_EXIT_TO_TOP_CLASS)
    expect(screen.queryByRole('dialog', { name: 'Network' })).not.toBeInTheDocument()

    await waitFor(() => {
      expect(document.getElementById(DESIGN_NETWORK_DRAWER_ID)).toBeNull()
    })
  })

  describe('panel placement', () => {
    afterEach(() => {
      vi.restoreAllMocks()
    })

    it('starts at the network button when the panel fits, and keeps that left while closing', async () => {
      const user = userEvent.setup()
      stubSelectorTrigger(DESIGN_NETWORK_DRAWER_ID, 120, 800)
      function ClosingDrawer() {
        const [open, setOpen] = useState(true)
        return (
          <>
            <button type="button" aria-controls={DESIGN_NETWORK_DRAWER_ID} aria-label="Network trigger">
              Network
            </button>
            <button type="button" onClick={() => setOpen(false)}>
              Close network
            </button>
            <DesignNetworkDrawer
              open={open}
              onOpen={() => setOpen(true)}
              onClose={() => setOpen(false)}
              onSelectNetwork={vi.fn()}
            />
          </>
        )
      }
      render(<ClosingDrawer />)

      const panel = screen.getByRole('dialog', { name: 'Network' })
      expect(panel).toHaveStyle({ left: '120px' })
      expect(panel).toHaveClass('right-auto')
      expect(panel).toHaveClass('rounded-bl-[32px]')
      expect(panel).toHaveClass('rounded-br-[32px]')
      expect(panel).not.toHaveClass('right-0')

      await user.click(screen.getByRole('button', { name: 'Close network' }))

      expect(document.getElementById(DESIGN_NETWORK_DRAWER_ID)).toHaveStyle({ left: '120px' })
    })

    it('pins to the left edge when aligning to the network button would overflow', () => {
      stubSelectorTrigger(DESIGN_NETWORK_DRAWER_ID, 200, 400)
      render(
        <>
          <button type="button" aria-controls={DESIGN_NETWORK_DRAWER_ID} aria-label="Network trigger">
            Network
          </button>
          <DesignNetworkDrawer open onOpen={vi.fn()} onClose={vi.fn()} onSelectNetwork={vi.fn()} />
        </>,
      )

      const panel = screen.getByRole('dialog', { name: 'Network' })
      expect(panel).toHaveStyle({ left: '0px' })
      expect(panel).toHaveClass('rounded-br-[32px]')
      expect(panel).not.toHaveClass('rounded-bl-[32px]')
    })

    it('moves to the left edge when a resize makes the anchored panel overflow', () => {
      stubSelectorTrigger(DESIGN_NETWORK_DRAWER_ID, 200, 800)
      render(
        <>
          <button type="button" aria-controls={DESIGN_NETWORK_DRAWER_ID} aria-label="Network trigger">
            Network
          </button>
          <DesignNetworkDrawer open onOpen={vi.fn()} onClose={vi.fn()} onSelectNetwork={vi.fn()} />
        </>,
      )

      const panel = screen.getByRole('dialog', { name: 'Network' })
      expect(panel).toHaveStyle({ left: '200px' })

      act(() => {
        vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(400)
        window.dispatchEvent(new Event('resize'))
      })

      expect(panel).toHaveStyle({ left: '0px' })
      expect(panel).not.toHaveClass('rounded-bl-[32px]')
    })
  })
})

