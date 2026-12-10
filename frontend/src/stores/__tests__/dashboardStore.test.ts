import { beforeEach, describe, expect, it } from 'vitest'
import {
  networkSwitchDashboardLoadingMessage,
  useDashboardStore,
} from '@/stores/dashboardStore'

describe('dashboardStore network switch loading', () => {
  beforeEach(() => {
    useDashboardStore.setState({ networkSwitchLoading: null })
  })

  it('names the network in the placeholder sentence', () => {
    expect(networkSwitchDashboardLoadingMessage('testnet')).toBe(
      'Loading data for Testnet network',
    )
  })

  it('keeps the successor placeholder when the previous signal is aborted', () => {
    const firstSwitch = new AbortController()
    const successorSwitch = new AbortController()
    const { beginNetworkSwitchLoading, endNetworkSwitchLoading } = useDashboardStore.getState()
    beginNetworkSwitchLoading(firstSwitch.signal, 'testnet', true)
    firstSwitch.abort()
    beginNetworkSwitchLoading(successorSwitch.signal, 'signet', true)

    endNetworkSwitchLoading(firstSwitch.signal)

    expect(useDashboardStore.getState().networkSwitchLoading).toEqual({
      signal: successorSwitch.signal,
      networkMode: 'signet',
      includeLayer2Rails: true,
    })

    endNetworkSwitchLoading(successorSwitch.signal)
    expect(useDashboardStore.getState().networkSwitchLoading).toBeNull()
  })

  it('lets a successor that does not load clear an aborted placeholder', () => {
    const abortedSwitch = new AbortController()
    const { beginNetworkSwitchLoading, endNetworkSwitchLoading, clearAbortedNetworkSwitchLoading } =
      useDashboardStore.getState()
    beginNetworkSwitchLoading(abortedSwitch.signal, 'testnet', false)
    abortedSwitch.abort()

    endNetworkSwitchLoading(abortedSwitch.signal)
    expect(useDashboardStore.getState().networkSwitchLoading?.networkMode).toBe('testnet')

    clearAbortedNetworkSwitchLoading()
    expect(useDashboardStore.getState().networkSwitchLoading).toBeNull()
  })

  it('does not clear a live placeholder from another signal', () => {
    const networkSwitch = new AbortController()
    const addressTypeSwitch = new AbortController()
    const { beginNetworkSwitchLoading, endNetworkSwitchLoading, clearAbortedNetworkSwitchLoading } =
      useDashboardStore.getState()
    beginNetworkSwitchLoading(networkSwitch.signal, 'signet', true)

    endNetworkSwitchLoading(addressTypeSwitch.signal)
    clearAbortedNetworkSwitchLoading()

    expect(useDashboardStore.getState().networkSwitchLoading?.signal).toBe(networkSwitch.signal)
  })
})
